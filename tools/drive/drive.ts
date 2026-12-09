// Drives an isolated Kvist in agent mode, over the bridge in src/main/agent/.
// Run `pnpm drive help` for the commands.
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROFILE_MARKER, type Reply, Request } from "../../src/main/agent/protocol.ts";

const R = Request.cases;

const root = join(import.meta.dirname, "../..");
const sessionFile = join(root, ".drive", "session");
const lockFile = join(root, ".drive", "lock");

interface Session {
  readonly dir: string;
  readonly socket: string;
  readonly pid: number;
  /**
   * When the child started, as `ps -o lstart` prints it: a reused PID shows
   * another time. Absent when `ps` could not read it, so nothing is killed.
   */
  readonly started?: string;
  readonly log: string;
}

const USAGE = `pnpm drive <command>

  start [--config file] [--build]   launch an isolated Kvist in the background
  stop                              quit it and delete its profile
  targets                           what can be named: chrome, overlay, palette, setup, tab:<id>
  state <loop> [path]               a loop's model: main, chrome, overlay, palette, setup, page[:<id>]
  dispatch <loop> <json>            send a Msg, checked against the loop's schema
  keys [target] <keys>              vim notation, as real key presses: gG, <Esc>, :open<CR>
  eval <target> <js>                run js: tab[:<id>] in the page, page[:<id>] in the tab preload
  shot [target] [--out file]        a PNG of the window, or of one target
  settle [--timeout ms]             wait until no Cmd runs and nothing loads
  log [loop] [--since n]            the Msg timeline: by seq for one loop, by time for all
  raise                             bring the window to the front, for tests that need focus`;

function fail(message: string): never {
  process.stderr.write(`drive: ${message}\n`);
  process.exit(1);
}

interface Flags {
  readonly rest: ReadonlyArray<string>;
  readonly named: ReadonlyMap<string, string>;
}

/** `--name value` flags out of the arguments, and what is left. */
function flags(args: ReadonlyArray<string>): Flags {
  const rest: string[] = [];
  const named = new Map<string, string>();

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;

    if (arg === "--build") named.set("build", "true");
    else if (arg.startsWith("--"))
      named.set(arg.slice(2), args[++i] ?? fail(`${arg} needs a value`));
    else rest.push(arg);
  }

  return { rest, named };
}

function readSession(): Session | undefined {
  if (!existsSync(sessionFile)) return undefined;

  // SAFETY: only `start` writes this file, always from a `Session`.
  return JSON.parse(readFileSync(sessionFile, "utf8")) as Session;
}

function request(socket: string, body: Request, timeout = 60_000): Promise<Reply> {
  return new Promise((done, failed) => {
    const connection = connect(socket);
    let buffered = "";

    const timer = setTimeout(() => {
      connection.destroy();
      failed(new Error("the bridge did not answer"));
    }, timeout);

    connection.setEncoding("utf8");
    connection.on("connect", () => connection.write(`${JSON.stringify(body)}\n`));
    connection.on("error", (error) => {
      clearTimeout(timer);
      failed(error);
    });
    connection.on("data", (chunk: string) => {
      buffered += chunk;
      const end = buffered.indexOf("\n");

      if (end === -1) return;
      clearTimeout(timer);
      connection.end();
      // SAFETY: the bridge writes every line with `replyLine`, from a `Reply`.
      done(JSON.parse(buffered.slice(0, end)) as Reply);
    });
  });
}

async function sendTo(session: Session, body: Request, timeout?: number): Promise<unknown> {
  const reply = await request(session.socket, body, timeout).catch((error: Error) =>
    fail(`${error.message} (log: ${session.log})`),
  );

  return reply.ok ? reply.value : fail(reply.error);
}

function send(body: Request, timeout?: number): Promise<unknown> {
  const session = readSession() ?? fail("not running; run `pnpm drive start` first");

  return sendTo(session, body, timeout);
}

const print = (value: unknown) => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
};

type Identity = "ours" | "other" | "unknown";

/** `ps` fields for a PID, or undefined when `ps` cannot be run or the PID is gone. */
function psField(pid: number, field: string, env = process.env): string | undefined {
  const result = spawnSync("ps", ["-p", String(pid), "-o", `${field}=`], { encoding: "utf8", env });

  if (result.error !== undefined) return undefined;
  const value = result.stdout.trim();

  return result.status === 0 && value !== "" ? value : undefined;
}

/** Whether `pid` is still the Electron that `start` launched. */
function identify(session: Session): Identity {
  if (!alive(session.pid)) return "other";

  if (session.started === undefined) return "unknown";
  const command = psField(session.pid, "command");
  const started = psField(session.pid, "lstart");

  if (command === undefined || started === undefined) return "unknown";

  return /electron/i.test(command) && started === session.started ? "ours" : "other";
}

/** Kills the agent's Electron and waits for it to exit. False when it may still be running. */
async function terminate(session: Session): Promise<boolean> {
  const identity = identify(session);

  if (identity === "unknown") return false;

  if (identity === "other") return true;
  process.kill(session.pid, "SIGKILL");

  for (let waited = 0; alive(session.pid) && waited < 5_000; waited += 100) await sleep(100);

  return identify(session) === "other";
}

/** Replaces the record in one step, so an interrupted write never leaves half a file. */
function saveSession(session: Session): void {
  const temp = `${sessionFile}.${process.pid}.tmp`;

  writeFileSync(temp, JSON.stringify(session, null, 2));
  renameSync(temp, sessionFile);
}

/** Deletes the session's profile, and its record only while the record is still this session's. */
function cleanUp(session: Session): void {
  rmSync(session.dir, { recursive: true, force: true });

  if (readSession()?.pid === session.pid) rmSync(sessionFile, { force: true });
}

const takeoverFile = `${lockFile}.takeover`;

const lockStartTime = (pid: number) =>
  psField(pid, "lstart", { ...process.env, TZ: "UTC", LC_ALL: "C" });

function readLock(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

function liveLockHolder(file: string): number | undefined {
  const [pidText, recorded] = readLock(file)?.trimEnd().split("\n") ?? [];
  const pid = Number(pidText);

  if (!Number.isSafeInteger(pid) || pid <= 0 || !alive(pid)) return undefined;
  const started = lockStartTime(pid);

  // Keep old PID-only locks and unverifiable owners until their process exits.
  return recorded === undefined || started === undefined || recorded === started ? pid : undefined;
}

/** Link a complete record so another process can never see a half-written lock. */
function claim(file: string, owner: string): boolean {
  const temp = `${file}.${process.pid}.tmp`;

  writeFileSync(temp, owner);

  try {
    linkSync(temp, file);

    return true;
  } catch {
    return false;
  } finally {
    rmSync(temp, { force: true });
  }
}

const releaseIfOurs = (file: string, owner: string) => {
  if (readLock(file) === owner) rmSync(file, { force: true });
};

function takeOver(owner: string): boolean {
  if (!claim(takeoverFile, owner)) {
    if (liveLockHolder(takeoverFile) !== undefined) return false;
    rmSync(takeoverFile, { force: true });

    if (!claim(takeoverFile, owner)) return false;
  }

  try {
    if (liveLockHolder(lockFile) !== undefined) return false;
    rmSync(lockFile, { force: true });

    return claim(lockFile, owner);
  } finally {
    releaseIfOurs(takeoverFile, owner);
  }
}

/** Lets one `start` or `stop` run at a time in this checkout. */
function lock(): void {
  const started = lockStartTime(process.pid) ?? fail("could not read drive's start time");
  const owner = `${process.pid}\n${started}`;

  mkdirSync(join(root, ".drive"), { recursive: true });

  if (!claim(lockFile, owner)) {
    const holder = liveLockHolder(lockFile);

    if (holder !== undefined) {
      fail(`another drive start or stop is running (pid ${holder})`);
    }

    if (!takeOver(owner)) fail("another drive start or stop is running");
  }

  process.on("exit", () => releaseIfOurs(lockFile, owner));
}

async function start(args: ReadonlyArray<string>): Promise<void> {
  const { named } = flags(args);

  lock();
  const running = readSession();

  if (running !== undefined) {
    if (alive(running.pid))
      fail(`already running (pid ${running.pid}); run \`pnpm drive stop\` first`);
    cleanUp(running);
  }

  if (named.has("build") || !existsSync(join(root, "dist/main/index.js"))) {
    const built = spawnSync(join(root, "node_modules/.bin/vp"), ["build"], {
      cwd: root,
      stdio: ["ignore", 2, 2],
    });

    if (built.status !== 0) fail("the build failed");
  }

  // Short, for the Unix socket path limit (104 bytes on macOS).
  const dir = mkdtempSync(join(tmpdir(), "kvist-agent-"));
  const config = join(dir, "config");

  mkdirSync(join(config, "kvist"), { recursive: true });
  mkdirSync(join(dir, "data", "kvist"), { recursive: true });
  writeFileSync(join(dir, "data", "kvist", AGENT_PROFILE_MARKER), "");
  writeFileSync(join(config, "kvist", AGENT_PROFILE_MARKER), "");
  mkdirSync(join(dir, "cache"));
  mkdirSync(join(dir, "downloads"));

  const seed = named.get("config");

  writeFileSync(
    join(config, "kvist", "config.toml"),
    seed === undefined ? "" : readFileSync(resolve(seed)),
  );

  const socket = join(dir, "bridge.sock");
  const log = join(dir, "kvist.log");
  const output = openSync(log, "a");
  // SAFETY: outside Electron, the electron package exports its binary's path.
  const electron = createRequire(import.meta.url)("electron") as string;

  const child = spawn(electron, ["."], {
    cwd: root,
    detached: true,
    stdio: ["ignore", output, output],
    env: {
      ...process.env,
      KVIST_AGENT: "1",
      KVIST_AGENT_SOCKET: socket,
      XDG_CONFIG_HOME: config,
      XDG_DATA_HOME: join(dir, "data"),
      XDG_CACHE_HOME: join(dir, "cache"),
      // A test download lands in the temp dir, not the user's Downloads. A seeded `[downloads] dir` still wins.
      XDG_DOWNLOAD_DIR: join(dir, "downloads"),
      ELECTRON_ENABLE_LOGGING: "1",
    },
  });

  child.unref();

  const pid = child.pid ?? fail("could not launch Electron");
  const unverified: Session = { dir, socket, pid, log };

  // Saved before `ps` runs, so `stop` can always find the child. If even this fails, nothing could stop it later.
  try {
    saveSession(unverified);
  } catch (error) {
    child.kill("SIGKILL");
    fail(`could not save the session: ${String(error)}`);
  }

  const started = psField(pid, "lstart");
  const session: Session = started === undefined ? unverified : { ...unverified, started };

  saveSession(session);

  for (let waited = 0; !existsSync(socket); waited += 100) {
    if (!alive(session.pid) || waited > 30_000) {
      process.stderr.write(readFileSync(log, "utf8").split("\n").slice(-30).join("\n"));

      if (!(await terminate(session)))
        fail(`Kvist did not start, and pid ${session.pid} may still run; the session is kept`);
      cleanUp(session);
      fail("Kvist did not start; its log is above");
    }

    await sleep(100);
  }

  // This child's own socket, not whatever the record says now.
  const settled = await request(socket, R.Settle.make({ timeout: 15_000 }), 20_000);

  if (!settled.ok) fail(settled.error);
  print(session);
}

async function stop(): Promise<void> {
  lock();
  const session = readSession() ?? fail("not running");

  if (alive(session.pid)) {
    await request(session.socket, R.Quit.make({}), 5_000).catch(() => undefined);

    for (let waited = 0; alive(session.pid) && waited < 10_000; waited += 100) await sleep(100);

    if (!(await terminate(session)))
      fail(`pid ${session.pid} may still run, or ps could not check it; the session is kept`);
  }

  cleanUp(session);
  print({ stopped: session.pid });
}

async function shot(args: ReadonlyArray<string>): Promise<void> {
  const { rest, named } = flags(args);
  const [target] = rest;
  const session = readSession() ?? fail("not running");

  const value = await sendTo(session, R.Shot.make(target === undefined ? {} : { target }));

  const png =
    typeof value === "object" && value !== null && "png" in value
      ? String(value.png)
      : fail("no PNG in the reply");

  const out = resolve(named.get("out") ?? join(session.dir, `shot-${Date.now()}.png`));

  writeFileSync(out, Buffer.from(png, "base64"));
  process.stdout.write(`${out}\n`);
}

/** The optional fields of a `Log` request. */
interface LogArgs {
  loop?: string;
  since?: number;
}

const commands = {
  start,
  stop,
  shot,
  targets: async () => print(await send(R.Targets.make({}))),
  state: async ([loop = fail("state needs a loop"), path]: ReadonlyArray<string>) =>
    print(await send(R.State.make(path === undefined ? { loop } : { loop, path }))),
  dispatch: async ([
    loop = fail("dispatch needs a loop"),
    msg = fail("dispatch needs a Msg as JSON"),
  ]: ReadonlyArray<string>) => print(await send(R.Dispatch.make({ loop, msg: JSON.parse(msg) }))),
  keys: async ([first = fail("keys needs keys"), second]: ReadonlyArray<string>) =>
    print(
      await send(
        R.Keys.make(second === undefined ? { keys: first } : { target: first, keys: second }),
      ),
    ),
  eval: async ([
    target = fail("eval needs a target"),
    js = fail("eval needs code"),
  ]: ReadonlyArray<string>) => print(await send(R.Eval.make({ target, js }))),
  settle: async (args: ReadonlyArray<string>) => {
    const timeout = Number(flags(args).named.get("timeout") ?? 5000);

    print(await send(R.Settle.make({ timeout }), timeout + 5000));
  },
  log: async (args: ReadonlyArray<string>) => {
    const { rest, named } = flags(args);
    const [loop] = rest;
    const since = named.get("since");
    const request: LogArgs = {};

    if (loop !== undefined) request.loop = loop;

    if (since !== undefined) request.since = Number(since);
    print(await send(R.Log.make(request)));
  },
  raise: async () => print(await send(R.Raise.make({}))),
  help: async () => process.stdout.write(`${USAGE}\n`),
} satisfies Readonly<Record<string, (args: ReadonlyArray<string>) => Promise<unknown>>>;

const isCommand = (name: string): name is keyof typeof commands => Object.hasOwn(commands, name);

const [name = "help", ...args] = process.argv.slice(2);

if (!isCommand(name)) fail(`unknown command ${name}\n\n${USAGE}`);

await commands[name](args);
