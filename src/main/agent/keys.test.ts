import { describe, expect, it } from "vite-plus/test";
import { keyEvents } from "./keys";

const down = (keyCode: string, ...modifiers: string[]) => ({ type: "keyDown", keyCode, modifiers });
const char = (keyCode: string, ...modifiers: string[]) => ({ type: "char", keyCode, modifiers });
const up = (keyCode: string, ...modifiers: string[]) => ({ type: "keyUp", keyCode, modifiers });

describe("keyEvents", () => {
  it("types a lower-case letter", () => {
    expect(keyEvents("g")).toEqual([down("g"), char("g"), up("g")]);
  });

  it("holds Shift for a capital, so G does not arrive as g", () => {
    expect(keyEvents("G")).toEqual([down("G", "shift"), char("G", "shift"), up("G", "shift")]);
  });

  it("sends a named key without a char", () => {
    expect(keyEvents("<Esc>")).toEqual([down("Escape"), up("Escape")]);
    expect(keyEvents("<Down>")).toEqual([down("Down"), up("Down")]);
  });

  it("gives Enter a char, for a form's submit", () => {
    expect(keyEvents("<CR>")).toEqual([down("Enter"), char("Enter"), up("Enter")]);
  });

  it("sends no char under Ctrl", () => {
    expect(keyEvents("<C-d>")).toEqual([down("d", "control"), up("d", "control")]);
  });

  it("reads <lt> as a literal <", () => {
    expect(keyEvents("<lt>")).toEqual([down("<"), char("<"), up("<")]);
  });

  it("spells space and plus the way Electron does", () => {
    expect(keyEvents(" +")).toEqual([
      down("Space"),
      char("Space"),
      up("Space"),
      down("Plus"),
      char("Plus"),
      up("Plus"),
    ]);
  });

  it("is undefined for something that is not keys", () => {
    expect(keyEvents("<Nope>")).toBeUndefined();
    expect(keyEvents("")).toBeUndefined();
  });
});
