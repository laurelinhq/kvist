import { Schema } from "effect";

export const Surface = Schema.Literals(["overlay", "palette", "setup"]);

export type Surface = typeof Surface.Type;

export const ChildRequest = Schema.Struct({
  surface: Surface,
  id: Schema.Int,
  url: Schema.String,
  frameName: Schema.String,
});

export type ChildRequest = typeof ChildRequest.Type;
