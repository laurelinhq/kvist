import { Cause, Effect, Exit, Match, Result, Schema, SchemaIssue } from "effect";
import type { Scope } from "effect";
import type { Program, Tagged } from "./program";
import { type CmdWatch, type Interpret, make, type Observer, type Store } from "./store";

/**
 * Dev tooling for `pnpm drive`: what a loop is doing, what it did, and a way
 * to poke it. Nothing here runs unless agent mode asked for it.
 */

/** A value JSON can carry unchanged. */
export type Json = null | boolean | number | string | ReadonlyArray<Json> | JsonObject;

export interface JsonObject {
  readonly [key: string]: Json;
}

export type Outcome = "done" | "failed" | "interrupted";

interface MsgEntry<Msg> {
  readonly kind: "msg";
  readonly seq: number;
  readonly at: number;
  readonly msg: Msg | null;
  readonly cmds: ReadonlyArray<{ readonly id: number; readonly tag: string }>;
  readonly changed: ReadonlyArray<string>;
}

/** How a finished Cmd is logged; already plain data. */
export interface CmdEndEntry {
  readonly kind: "cmd-end";
  readonly seq: number;
  readonly at: number;
  readonly id: number;
  readonly tag: string;
  readonly outcome: Outcome;
  readonly cause: string | undefined;
  readonly msgs: ReadonlyArray<string>;
}

type Entry<Msg> = MsgEntry<Msg> | CmdEndEntry;

/** How a handled Msg is logged: its payload as JSON, cut when long. */
export interface MsgLog {
  readonly kind: "msg";
  readonly seq: number;
  readonly at: number;
  readonly tag: string;
  readonly msg: Json;
  readonly cmds: ReadonlyArray<{ readonly id: number; readonly tag: string }>;
  readonly changed: ReadonlyArray<string>;
}

export type LogEntry = MsgLog | CmdEndEntry;

/** An observer that also answers what is running now and what happened. */
export interface Inspector<Model, Msg, Cmd> extends Observer<Model, Msg, Cmd> {
  /** The tags of every Cmd still running. Empty means the loop is idle. */
  readonly busy: () => ReadonlyArray<string>;
  /** Entries after `since`, oldest first, as JSON. */
  readonly log: (since?: number) => ReadonlyArray<LogEntry>;
}

/** Longest JSON text one log payload keeps; a longer one is cut. */
export const PAYLOAD_LIMIT = 2048;

const isPlainObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" &&
  value !== null &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

/**
 * The model paths that changed, down to `depth` levels. Updates keep a slice
 * that did not change, so a reference check is the whole diff.
 */
export function changedPaths(before: unknown, after: unknown, depth = 2, prefix = ""): string[] {
  if (Object.is(before, after)) return [];

  if (depth === 0 || !isPlainObject(before) || !isPlainObject(after)) {
    return prefix === "" ? ["."] : [prefix];
  }

  const paths: string[] = [];

  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const path = prefix === "" ? key : `${prefix}.${key}`;

    paths.push(...changedPaths(before[key], after[key], depth - 1, path));
  }

  return paths.length === 0 && prefix !== "" ? [prefix] : paths;
}

/** JSON text for any model or Msg: a Map becomes its entries and a Set its values. */
export function toJson(value: unknown): string {
  try {
    return (
      JSON.stringify(value, (_key, item: unknown) => {
        if (item instanceof Map) return [...item.entries()];

        if (item instanceof Set) return [...item.values()];

        if (typeof item === "bigint") return item.toString();

        if (item instanceof Error) return { name: item.name, message: item.message };

        return item;
      }) ?? "null"
    );
  } catch (error) {
    return JSON.stringify({ unencodable: String(error) });
  }
}

/** Parses text that `toJson` wrote. */
// SAFETY: `JSON.parse` of JSON text only ever yields null, booleans, numbers, strings, arrays and objects.
const parseJson = (text: string): Json => JSON.parse(text) as Json;

/** `value` as plain JSON data. */
export const toJsonValue = (value: unknown): Json => parseJson(toJson(value));

/** Like `toJsonValue`, but a payload over the limit becomes its cut text. */
function payload(value: unknown): Json {
  const text = toJson(value);

  return text.length > PAYLOAD_LIMIT
    ? { truncated: text.slice(0, PAYLOAD_LIMIT) }
    : parseJson(text);
}

/** The value at a dot path, like `tabs.activeId`. A Map is read by key. */
export function pick(value: unknown, path: string | undefined): unknown {
  if (path === undefined || path === "" || path === ".") return value;
  let current = value;

  for (const key of path.split(".")) {
    if (current instanceof Map) {
      current = current.has(key) ? current.get(key) : current.get(Number(key));
    } else if (typeof current === "object" && current !== null) {
      current = Object.getOwnPropertyDescriptor(current, key)?.value;
    } else {
      return undefined;
    }
  }

  return current;
}

const outcomeOf = (exit: Exit.Exit<void, unknown>): Outcome => {
  if (Exit.isSuccess(exit)) return "done";

  return Cause.hasInterruptsOnly(exit.cause) ? "interrupted" : "failed";
};

function logged<Msg extends Tagged>(entry: Entry<Msg>): LogEntry {
  if (entry.kind === "cmd-end") return entry;

  return {
    kind: entry.kind,
    seq: entry.seq,
    at: entry.at,
    tag: entry.msg === null ? "(init)" : entry.msg._tag,
    msg: payload(entry.msg),
    cmds: entry.cmds,
    changed: entry.changed,
  };
}

/** Records into a ring buffer of `limit` entries and tracks running Cmds. */
export function inspector<Model, Msg extends Tagged, Cmd extends Tagged>(
  limit = 1000,
  now: () => number = Date.now,
): Inspector<Model, Msg, Cmd> {
  const entries: Array<Entry<Msg>> = [];
  const running = new Map<number, string>();
  let seq = 0;
  let nextCmd = 0;

  const record = (entry: Entry<Msg>): void => {
    entries.push(entry);

    if (entries.length > limit) entries.splice(0, entries.length - limit);
  };

  const watch = (id: number, tag: string): CmdWatch<Msg> => {
    const msgs: string[] = [];

    running.set(id, tag);

    return {
      dispatched: (msg) => msgs.push(msg._tag),
      ended: (exit) => {
        running.delete(id);
        const outcome = outcomeOf(exit);

        record({
          kind: "cmd-end",
          seq: ++seq,
          at: now(),
          id,
          tag,
          outcome,
          cause:
            outcome === "failed" && Exit.isFailure(exit) ? Cause.pretty(exit.cause) : undefined,
          msgs,
        });
      },
    };
  };

  return {
    handled: (msg, before, after, cmds) => {
      const started = cmds.map((cmd) => ({ id: ++nextCmd, tag: cmd._tag }));

      record({
        kind: "msg",
        seq: ++seq,
        at: now(),
        msg,
        cmds: started,
        changed: changedPaths(before, after),
      });

      return started.map(({ id, tag }) => watch(id, tag));
    },
    busy: () => [...running.values()],
    log: (since = 0) => entries.flatMap((entry) => (entry.seq > since ? [logged(entry)] : [])),
  };
}

/** The path of the first key an issue says is missing. */
function missingKey(
  issue: SchemaIssue.Issue,
  at: ReadonlyArray<PropertyKey> = [],
): ReadonlyArray<PropertyKey> | undefined {
  return Match.value(issue).pipe(
    Match.tag("MissingKey", () => at),
    Match.tag("Pointer", (pointer) => missingKey(pointer.issue, [...at, ...pointer.path])),
    Match.tag("Composite", "AnyOf", (many) => {
      for (const inner of many.issues) {
        const path = missingKey(inner, at);

        if (path !== undefined) return path;
      }

      return undefined;
    }),
    Match.orElse(() => undefined),
  );
}

/** A copy of `input` with `undefined` at `path`, when the parent is an object without that key. */
function withUndefinedAt(input: unknown, path: ReadonlyArray<PropertyKey>): unknown {
  const copy = structuredClone(input);
  const parent = pick(copy, path.slice(0, -1).map(String).join("."));
  const key = path.at(-1);

  if (!isPlainObject(parent) || key === undefined || Object.hasOwn(parent, key)) return undefined;
  Object.defineProperty(parent, key, { value: undefined, enumerable: true, writable: true });

  return copy;
}

/**
 * Decodes a Msg that came as JSON. JSON has no `undefined`, so a missing key
 * is read as `undefined` when its field allows that.
 */
function decodeFromJson<Msg>(schema: Schema.Codec<Msg, unknown>) {
  const decode = Schema.decodeUnknownResult(schema);

  return (input: unknown) => {
    const first = decode(input);
    let result = first;
    let current = input;

    for (let tries = 0; tries < 32 && Result.isFailure(result); tries++) {
      const path = missingKey(result.failure.issue);
      const filled = path === undefined ? undefined : withUndefinedAt(current, path);

      if (filled === undefined) break;
      current = filled;
      result = decode(current);
    }

    return Result.isSuccess(result) ? result : first;
  };
}

/** One loop as `pnpm drive` sees it. Every answer is plain JSON. */
export interface Loop {
  readonly state: (path?: string) => Json;
  readonly dispatch: (msg: unknown) => { readonly ok: true } | { readonly error: string };
  readonly busy: () => ReadonlyArray<string>;
  readonly log: (since?: number) => ReadonlyArray<LogEntry>;
}

const loops = new Map<string, Loop>();

/**
 * Makes a loop reachable by name, here and on `globalThis.__kvist.loops`,
 * where the bridge's evaluate finds it in a renderer.
 */
export function registerLoop<Model, Msg extends Tagged, Cmd extends Tagged>(
  name: string,
  store: Store<Model, Msg>,
  schema: Schema.Codec<Msg, unknown>,
  inspect: Inspector<Model, Msg, Cmd>,
): Loop {
  const decode = decodeFromJson(schema);

  const loop: Loop = {
    state: (path) => toJsonValue(pick(store.get(), path) ?? null),
    dispatch: (input) => {
      const decoded = decode(input);

      if (Result.isFailure(decoded)) return { error: decoded.failure.message };
      store.dispatch(decoded.success);

      return { ok: true };
    },
    busy: inspect.busy,
    log: inspect.log,
  };

  loops.set(name, loop);

  // SAFETY: `__kvist` is written only here, always with this shape.
  const global = globalThis as { __kvist?: { loops: Record<string, Loop> } };

  global.__kvist ??= { loops: {} };
  global.__kvist.loops[name] = loop;

  return loop;
}

/** A loop registered in this process. */
export const loopNamed = (name: string): Loop | undefined => loops.get(name);

/**
 * Runs a program as `make` does, plus a registered inspector when `enabled`. Disabled, it is plain
 * `make`: nothing is recorded and nothing is exposed.
 */
export function inspectable<Model, Msg extends Tagged, Cmd extends Tagged, E, R>(
  name: string,
  schema: Schema.Codec<Msg, unknown>,
  enabled: boolean,
  program: Program<Model, Msg, Cmd>,
  interpret: Interpret<Msg, Cmd, E, R>,
): Effect.Effect<Store<Model, Msg>, never, R | Scope.Scope> {
  if (!enabled) return make(program, interpret);
  const inspect = inspector<Model, Msg, Cmd>();

  return Effect.tap(make(program, interpret, inspect), (store) =>
    Effect.sync(() => registerLoop(name, store, schema, inspect)),
  );
}
