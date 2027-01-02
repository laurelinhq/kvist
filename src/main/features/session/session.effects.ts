import { Effect } from "effect";
import type { Interpret } from "../../../shared/tea/store";
import { SessionRepo } from "../../services/session-repo";
import { Cmd } from "./session.program";

export const interpret: Interpret<never, Cmd, never, SessionRepo> = (cmd) =>
  Effect.flatMap(Effect.service(SessionRepo), (repo) =>
    Cmd.match(cmd, {
      SaveSession: ({ state, at }) => Effect.asVoid(repo.save(state, at)),
      MarkSessionClean: ({ bounds }) => repo.markClean(bounds),
    }),
  );
