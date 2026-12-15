// Launches, reaches and stops an isolated Kvist in agent mode. `pnpm drive`
// and `pnpm perf` share it, and with it one lock and one session record.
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
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Writable } from "node:stream";
import { AGENT_PROFILE_MARKER, type Reply, Request } from "../../src/main/agent/protocol.ts";

const R = Request.cases;

export const root = join(import.meta.dirname, "../..");
const sessionFile = join(root, ".drive", "session");
const lockDatabase = join(root, ".drive", "lock.db");

/** Why a drive command stopped. The CLI prints the message; a library caller may clean up first. */
export class DriveError extends Error {}

export function fail(message: string): never {
  throw new DriveError(message);
}

export interface Session {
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

function readRecord(): SessionRecord | undefined {
  if (!existsSync(sessionFile)) return undefined;

  // SAFETY: only `launch` writes this file, always from a `SessionRecord`.
  return JSON.parse(readFileSync(sessionFile, "utf8")) as SessionRecord;
}

export function readSession(): Session | undefined {
  const record = readRecord();

  return record?.pid === undefined ? undefined : record;
}

export function request(socket: string, body: Request, timeout = 60_000): Promise<Reply> {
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

/** Sends one request and returns its value, or throws a `DriveError`. */
export async function sendTo(session: Session, body: Request, timeout?: number): Promise<unknown> {
  const reply = await request(session.socket, body, timeout).catch((error: Error) =>
    fail(`${error.message} (log: ${session.log})`),
  );

  return reply.ok ? reply.value : fail(reply.error);
}

export const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export const alive = (pid: number): boolean => {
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

/** Whether `pid` is still the Electron that `launch` started. */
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
  forget(record);
}

/** Removes the record but keeps the profile, for a relaunch into it. */
function forget(record: SessionRecord): void {
  if (readRecord()?.dir === record.dir) rmSync(sessionFile, { force: true });
}

const SQLITE_BUSY = 5;

/** Extended codes such as `SQLITE_BUSY_RECOVERY` keep the primary code in the low byte. */
const isBusy = (error: unknown): boolean =>
  error instanceof Error &&
  "errcode" in error &&
  typeof error.errcode === "number" &&
  (error.errcode & 0xff) === SQLITE_BUSY;

let locked = false;

/**
 * Lets one launch or stop run at a time in this checkout, until this process
 * exits, even by a crash. Never delete the database: a new file would take a
 * second lock beside the held one.
 */
export function lock(): void {
  if (locked) return;
  mkdirSync(join(root, ".drive"), { recursive: true });

  try {
    const database = new DatabaseSync(lockDatabase, { timeout: 0 });

    database.exec("BEGIN IMMEDIATE");
    locked = true;
    // The listener keeps the handle referenced, so garbage collection never releases the lock early.
    process.on("exit", () => database.close());
  } catch (error) {
    if (isBusy(error)) fail("another drive or perf run is starting or stopping Kvist");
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

/** The folders and markers of a new agent profile, with `config` as its `config.toml`. */
function makeProfile(dir: string, config: string | Buffer): void {
  const configDir = join(dir, "config");

  mkdirSync(join(configDir, "kvist"), { recursive: true });
  mkdirSync(join(dir, "data", "kvist"), { recursive: true });
  writeFileSync(join(dir, "data", "kvist", AGENT_PROFILE_MARKER), "");
  writeFileSync(join(configDir, "kvist", AGENT_PROFILE_MARKER), "");
  mkdirSync(join(dir, "cache"));
  mkdirSync(join(dir, "downloads"));
  writeFileSync(join(configDir, "kvist", "config.toml"), config);
}

export interface LaunchOptions {
  /** The new profile's `config.toml`. Ignored when `profile` is reused. */
  readonly config?: string | Buffer;
  /** Builds first even when `dist/` exists. */
  readonly build?: boolean;
  /** Reuses a profile kept by `shutdown({ keepProfile: true })`. */
  readonly profile?: string;
  /** Extra Electron switches, such as `--js-flags=--expose-gc`. */
  readonly args?: ReadonlyArray<string>;
  /** Extra environment for Electron. */
  readonly env?: Readonly<Record<string, string>>;
  /** Writes into the profile before Electron starts. */
  readonly seed?: ((dir: string) => void) | undefined;
}

/** Starts an isolated Kvist in the background and waits until it settles. */
export async function launch(options: LaunchOptions = {}): Promise<Session> {
  lock();
  const previous = readRecord();

  if (previous !== undefined) {
    if (previous.pid !== undefined && alive(previous.pid))
      fail(`already running (pid ${previous.pid}); run \`pnpm drive stop\` first`);
    cleanUp(previous);
  }

  if (options.build === true || !existsSync(join(root, "dist/main/index.js"))) {
    const built = spawnSync(join(root, "node_modules/.bin/vp"), ["build"], {
      cwd: root,
      stdio: ["ignore", 2, 2],
    });

    if (built.status !== 0) fail("the build failed");
  }

  // Short, for the Unix socket path limit (104 bytes on macOS).
  const dir = options.profile ?? mkdtempSync(join(tmpdir(), "kvist-agent-"));
  const profile: StagedProfile = { dir };

  // Publish the directory before copying any private config into it.
  try {
    saveRecord(profile);
  } catch (error) {
    if (options.profile === undefined) rmSync(dir, { recursive: true, force: true });
    fail(`could not record the staged profile: ${String(error)}`);
  }

  if (options.profile === undefined) makeProfile(dir, options.config ?? "");
  options.seed?.(dir);

  const socket = join(dir, "bridge.sock");

  // A bridge that was killed leaves its socket, which would read as ready.
  rmSync(socket, { force: true });
  const log = join(dir, "kvist.log");
  const output = openSync(log, "a");
  // SAFETY: outside Electron, the electron package exports its binary's path.
  const electron = createRequire(import.meta.url)("electron") as string;

  const child = spawn(
    "/bin/sh",
    ["-c", LAUNCH_GATE, "kvist-drive-gate", electron, ...(options.args ?? []), "."],
    {
      cwd: root,
      detached: true,
      stdio: ["pipe", output, output],
      env: {
        ...process.env,
        ...options.env,
        KVIST_AGENT: "1",
        KVIST_AGENT_SOCKET: socket,
        XDG_CONFIG_HOME: join(dir, "config"),
        XDG_DATA_HOME: join(dir, "data"),
        XDG_CACHE_HOME: join(dir, "cache"),
        // A test download lands in the temp dir, not the user's Downloads. A seeded `[downloads] dir` still wins.
        XDG_DOWNLOAD_DIR: join(dir, "downloads"),
        ELECTRON_ENABLE_LOGGING: "1",
      },
    },
  );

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

  return session;
}

export type Stopped = { readonly stopped: number } | { readonly removed: string };

/**
 * Quits Kvist, then deletes its profile unless `keepProfile`. A kept profile
 * is no longer recorded: pass it to `launch` to start in it again.
 */
export async function shutdown(keepProfile = false): Promise<Stopped> {
  lock();
  const session = readRecord() ?? fail("not running");

  if (session.pid === undefined) {
    cleanUp(session);

    return { removed: session.dir };
  }

  if (alive(session.pid)) {
    await request(session.socket, R.Quit.make({}), 5_000).catch(() => undefined);

    for (let waited = 0; alive(session.pid) && waited < 10_000; waited += 100) await sleep(100);

    if (!(await terminate(session)))
      fail(`pid ${session.pid} may still run, or ps could not check it; the session is kept`);
  }

  if (keepProfile) forget(session);
  else cleanUp(session);

  return { stopped: session.pid };
}
