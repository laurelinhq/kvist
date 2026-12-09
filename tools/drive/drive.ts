// Drives an isolated Kvist in agent mode, over the bridge in src/main/agent/.
// Run `pnpm drive help` for the commands.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
  existsSync,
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
import { DatabaseSync } from "node:sqlite";
import type { Writable } from "node:stream";
import { AGENT_PROFILE_MARKER, type Reply, Request } from "../../src/main/agent/protocol.ts";

const R = Request.cases;

const root = join(import.meta.dirname, "../..");
const sessionFile = join(root, ".drive", "session");
const lockDatabase = join(root, ".drive", "lock.db");

interface Session {
  readonly dir: string;
  readonly socket: string;
  readonly pid: number;
  /**
   * When the launch shell started, as `ps -o lstart` prints it. It survives the
   * shell's exec into Electron, and a reused PID shows another time. Absent
   * only in records from older drives, so nothing is killed.
   */
  readonly started?: string;
  readonly log: string;
}

interface StagedProfile {
  readonly dir: string;
  readonly pid?: never;
}

type SessionRecord = Session | StagedProfile;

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

function readRecord(): SessionRecord | undefined {
  if (!existsSync(sessionFile)) return undefined;

  // SAFETY: only `start` writes this file, always from a `SessionRecord`.
  return JSON.parse(readFileSync(sessionFile, "utf8")) as SessionRecord;
}

function readSession(): Session | undefined {
  const record = readRecord();

  return record?.pid === undefined ? undefined : record;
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
function psField(pid: number, field: string): string | undefined {
  const result = spawnSync("ps", ["-p", String(pid), "-o", `${field}=`], { encoding: "utf8" });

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

  if (started !== session.started) return "other";

  return /electron/i.test(command) ? "ours" : "unknown";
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
function saveRecord(record: SessionRecord): void {
  const temp = `${sessionFile}.${process.pid}.tmp`;

  writeFileSync(temp, JSON.stringify(record, null, 2));
  renameSync(temp, sessionFile);
}

/** Deletes the profile before its record, so an interrupted cleanup can resume. */
function cleanUp(record: SessionRecord): void {
  rmSync(record.dir, { recursive: true, force: true });

  if (readRecord()?.dir === record.dir) rmSync(sessionFile, { force: true });
}

const SQLITE_BUSY = 5;

/** Extended codes such as `SQLITE_BUSY_RECOVERY` keep the primary code in the low byte. */
const isBusy = (error: unknown): boolean =>
  error instanceof Error &&
  "errcode" in error &&
  typeof error.errcode === "number" &&
  (error.errcode & 0xff) === SQLITE_BUSY;

/**
 * Lets one `start` or `stop` run at a time in this checkout. The open
 * transaction holds the file lock until exit, even a crash. Never delete the
 * database: a new file would take a second lock beside the held one.
 */
function lock(): void {
  mkdirSync(join(root, ".drive"), { recursive: true });

  try {
    const database = new DatabaseSync(lockDatabase, { timeout: 0 });

    database.exec("BEGIN IMMEDIATE");
    // The listener keeps the handle referenced, so garbage collection never releases the lock early.
    process.on("exit", () => database.close());
  } catch (error) {
    if (isBusy(error)) fail("another drive start or stop is running");
    fail(`could not lock ${lockDatabase}: ${String(error)}`);
  }
}

/** Execs Electron only after reading `ready`. On EOF it exits, so a drive that dies first leaves no Electron. */
const LAUNCH_GATE = 'IFS= read -r line && [ "$line" = ready ] && exec "$@" </dev/null; exit 1';

/** Closes the gate unopened, so the shell exits without starting Electron. */
function abandonLaunch(child: ChildProcess, profile: StagedProfile, message: string): never {
  child.stdin?.destroy();
  cleanUp(profile);
  fail(`${message}; Electron was not started`);
}

function openGate(stdin: Writable): Promise<void> {
  return new Promise((done, failed) => {
    stdin.once("error", failed);
    stdin.write("ready\n", (error) => {
      stdin.destroy();

      if (error === undefined || error === null) done();
      else failed(error);
    });
  });
}

/** Shows the log, then removes the session only once its process is known to be gone. */
async function abandonSession(session: Session, reason: string): Promise<never> {
  process.stderr.write(readFileSync(session.log, "utf8").split("\n").slice(-30).join("\n"));

  if (!(await terminate(session)))
    fail(
      `${reason}, and pid ${session.pid} may still run; the session is kept. Run \`pnpm drive stop\` to retry cleanup.`,
    );
  cleanUp(session);
  fail(`${reason}; its log is above`);
}

async function start(args: ReadonlyArray<string>): Promise<void> {
  const { named } = flags(args);

  lock();
  const previous = readRecord();

  if (previous !== undefined) {
    if (previous.pid !== undefined && alive(previous.pid))
      fail(`already running (pid ${previous.pid}); run \`pnpm drive stop\` first`);
    cleanUp(previous);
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
  const profile: StagedProfile = { dir };

  // Publish the empty directory before copying any private config into it.
  try {
    saveRecord(profile);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    fail(`could not record the staged profile: ${String(error)}`);
  }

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

  const child = spawn("/bin/sh", ["-c", LAUNCH_GATE, "kvist-drive-gate", electron, "."], {
    cwd: root,
    detached: true,
    stdio: ["pipe", output, output],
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

  const launchFailed = (error: Error) =>
    abandonLaunch(child, profile, `could not run /bin/sh: ${error.message}`);

  child.once("error", launchFailed);
  await new Promise((done) => child.once("spawn", done));
  child.off("error", launchFailed);
  child.unref();

  const stdin = child.stdin ?? abandonLaunch(child, profile, "the launch shell has no stdin");
  const pid = child.pid ?? abandonLaunch(child, profile, "the launch shell has no pid");

  const started =
    psField(pid, "lstart") ?? abandonLaunch(child, profile, `ps could not read pid ${pid}`);

  const session: Session = { dir, socket, pid, started, log };

  // The record lands before the gate opens, so `stop` can always find the Electron that follows.
  try {
    saveRecord(session);
  } catch (error) {
    abandonLaunch(child, profile, `could not save the session: ${String(error)}`);
  }

  await openGate(stdin).catch((error: Error) =>
    abandonSession(session, `could not open the launch gate: ${error.message}`),
  );

  for (let waited = 0; !existsSync(socket); waited += 100) {
    if (!alive(session.pid) || waited > 30_000)
      await abandonSession(session, "Kvist did not start");

    await sleep(100);
  }

  // This child's own socket, not whatever the record says now.
  const settled = await request(socket, R.Settle.make({ timeout: 15_000 }), 20_000).catch(
    (error: Error) => abandonSession(session, `readiness check failed: ${error.message}`),
  );

  if (!settled.ok) return abandonSession(session, `readiness check failed: ${settled.error}`);
  print(session);
}

async function stop(): Promise<void> {
  lock();
  const session = readRecord() ?? fail("not running");

  if (session.pid === undefined) {
    cleanUp(session);
    print({ removed: session.dir });

    return;
  }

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
