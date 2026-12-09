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
});

export type Request = typeof Request.Type;

/**
 * `pnpm drive` creates this file in the data directory it makes. The bridge
 * starts only where it exists, so it never drives an everyday profile.
 */
export const AGENT_PROFILE_MARKER = "agent-profile";

/** One reply line: a value, or why there is none. */
export type Reply =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: string };

const decode = Schema.decodeUnknownResult(Schema.fromJsonString(Request));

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
