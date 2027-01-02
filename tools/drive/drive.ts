// Drives an isolated Kvist in agent mode, over the bridge in src/main/agent/.
// Run `pnpm drive help` for the commands.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Request, runnerOnly } from "../../src/main/agent/protocol.ts";
import { DriveError, fail, launch, readSession, sendTo, shutdown } from "./session.ts";

const R = Request.cases;

const USAGE = `pnpm drive <command>

  start [--config file] [--build]   launch an isolated Kvist in the background
  restart [--kill]                  quit it, or crash it, and start again in the same profile
  stop                              quit it and delete its profile
  targets                           what can be named: chrome, overlay, palette, setup, tab:<id>
  state <loop> [path]               main, chrome, page[:<id>] or chrome slice: overlay, palette, setup
  dispatch <loop> <json>            send a Msg, checked against the loop or slice schema
  keys [target] <keys>              vim notation, as real key presses: gG, <Esc>, :open<CR>
  eval <target> <js>                run js: tab[:<id>] in the page, page[:<id>] in the tab preload
  shot [target] [--out file]        a PNG of the window, or of one target
  settle [--timeout ms]             wait until no Cmd runs and nothing loads
  log [loop] [--since n]            the Msg timeline: by seq for one loop, by time for all
  raise                             bring the window to the front, for tests that need focus`;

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

    if (arg === "--build" || arg === "--kill") named.set(arg.slice(2), "true");
    else if (arg.startsWith("--"))
      named.set(arg.slice(2), args[++i] ?? fail(`${arg} needs a value`));
    else rest.push(arg);
  }

  return { rest, named };
}

function send(body: Request, timeout?: number): Promise<unknown> {
  const session = readSession() ?? fail("not running; run `pnpm drive start` first");

  if (session.perf === true && runnerOnly(body)) {
    fail("pnpm perf owns this session; wait for the run to finish before sending input");
  }

  return sendTo(session, body, timeout);
}

const print = (value: unknown) => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);

async function start(args: ReadonlyArray<string>): Promise<void> {
  const { named } = flags(args);
  const seed = named.get("config");

  print(
    await launch({
      build: named.has("build"),
      config: seed === undefined ? "" : readFileSync(resolve(seed)),
    }),
  );
}

async function restart(args: ReadonlyArray<string>): Promise<void> {
  const reuse = readSession() ?? fail("not running; run `pnpm drive start` first");

  if (reuse.perf === true) fail("pnpm perf owns this session; wait for the run to finish");

  print(await launch({ reuse, crash: flags(args).named.has("kill") }));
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
  restart,
  stop: async () => print(await shutdown()),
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

try {
  if (!isCommand(name)) fail(`unknown command ${name}\n\n${USAGE}`);

  await commands[name](args);
} catch (error) {
  if (!(error instanceof DriveError)) throw error;
  process.stderr.write(`drive: ${error.message}\n`);
  process.exit(1);
}
