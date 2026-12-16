import { Schema } from "effect";

/**
 * What `pnpm drive` sends the bridge, one JSON object per line. The client
 * in `tools/drive` imports this file under Node's type stripping, so it
 * imports nothing but `effect`.
 */
export const Request = Schema.TaggedUnion({
  Targets: {},
  State: { loop: Schema.String, path: Schema.optionalKey(Schema.String) },
  Dispatch: { loop: Schema.String, msg: Schema.Unknown },
  Keys: { target: Schema.optionalKey(Schema.String), keys: Schema.String },
  Eval: { target: Schema.String, js: Schema.String },
  Shot: { target: Schema.optionalKey(Schema.String) },
  Settle: { timeout: Schema.optionalKey(Schema.Number) },
  Log: { loop: Schema.optionalKey(Schema.String), since: Schema.optionalKey(Schema.Number) },
  Raise: {},
  Quit: {},
  /** What every probe measured since the last reset; `pnpm perf` only. */
  Perf: { reset: Schema.optionalKey(Schema.Boolean) },
  /** The effective state and engine of the blocker attached to this session. */
  Adblock: {},
  /** Every process, with the surfaces it renders. */
  Processes: {},
  /** A full garbage collection in main and every renderer that allows it. */
  Gc: {},
  /** Starts a Chromium trace, or stops it and saves it in the agent profile. */
  Trace: {
    action: Schema.Literals(["start", "stop"]),
    categories: Schema.optionalKey(Schema.String),
  },
});

export type Request = typeof Request.Type;

export const AdblockStatus = Schema.Struct({
  enabled: Schema.Boolean,
  engineHash: Schema.NullOr(Schema.String),
});

export type AdblockStatus = typeof AdblockStatus.Type;

const RunnerRequest = Schema.Struct({ request: Request, perfToken: Schema.String });

export type WireRequest = Request | typeof RunnerRequest.Type;

/** Requests that can alter a running benchmark. Quit stays available for Drive recovery. */
export function runnerOnly(request: Request): boolean {
  const is = Request.guards;

  return (
    is.Dispatch(request) ||
    is.Keys(request) ||
    is.Eval(request) ||
    is.Raise(request) ||
    is.Perf(request) ||
    is.Gc(request) ||
    is.Trace(request)
  );
}

/** A trace stays inside the same private profile as its bridge socket. */
export const tracePathForSocket = (socket: string): string => `${socket}.pftrace`;

/**
 * `pnpm drive` creates this file in the config and data directories it
 * makes. Agent mode starts only where both exist (`agent/mode.ts`).
 */
export const AGENT_PROFILE_MARKER = "agent-profile";

/** One reply line: a value, or why there is none. */
export type Reply =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: string };

const decode = Schema.decodeUnknownResult(
  Schema.fromJsonString(Schema.Union([Request, RunnerRequest])),
);

/** Reads one request line; a bad line is an error reply, never a throw. */
export const parseRequest = (line: string) => decode(line);

/** JSON has no BigInt; Electron's evaluate can return one. */
const encodable = (_key: string, value: unknown): unknown =>
  typeof value === "bigint" ? value.toString() : value;

/** The reply line for `reply`. A value JSON cannot hold becomes an error reply. */
export function replyLine(reply: Reply): string {
  try {
    return `${JSON.stringify(reply, encodable)}\n`;
  } catch (error) {
    return `${JSON.stringify({ ok: false, error: `reply is not JSON: ${String(error)}` })}\n`;
  }
}
