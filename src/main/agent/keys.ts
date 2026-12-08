import type { KeyToken } from "../../shared/schema/keymap";
import { parseKeys } from "../features/vim/keybinds";

type Modifier = "shift" | "control" | "alt" | "meta";

/** One `webContents.sendInputEvent` call. */
export interface KeyEvent {
  readonly type: "keyDown" | "char" | "keyUp";
  readonly keyCode: string;
  readonly modifiers: ReadonlyArray<Modifier>;
}

/** `KeyboardEvent.key` names that Electron's accelerator key codes spell another way. */
const KEY_CODES: ReadonlyMap<string, string> = new Map([
  ["ArrowUp", "Up"],
  ["ArrowDown", "Down"],
  ["ArrowLeft", "Left"],
  ["ArrowRight", "Right"],
  [" ", "Space"],
  ["+", "Plus"],
]);

const isLetter = (key: string): boolean => /^[a-z]$/i.test(key);

const isSingle = (key: string): boolean => /^.$/su.test(key);

function modifiersOf(token: KeyToken): Modifier[] {
  const held: Modifier[] = [];

  if (token.shift) held.push("shift");

  if (token.control) held.push("control");

  if (token.alt) held.push("alt");

  if (token.meta) held.push("meta");

  return held;
}

/**
 * The events one key sends. A typed character also gets a `char` event, so
 * an input receives the text; Enter gets one too, for a form's submit.
 */
function eventsFor(token: KeyToken): KeyEvent[] {
  const keyCode =
    KEY_CODES.get(token.key) ??
    (isLetter(token.key) && token.shift ? token.key.toUpperCase() : token.key);

  const modifiers = modifiersOf(token);

  const types =
    isSingle(token.key) || token.key === "Enter"
      ? (["keyDown", "char", "keyUp"] as const)
      : (["keyDown", "keyUp"] as const);

  const typed = !token.control && !token.meta;

  return types.flatMap((type) => (type === "char" && !typed ? [] : [{ type, keyCode, modifiers }]));
}

/**
 * Vim notation, `gG`, `<Esc>`, `:open<CR>`, as input events. A capital gets
 * Shift, or `G` would arrive as `g`. Undefined when the notation is not keys.
 */
export function keyEvents(notation: string): ReadonlyArray<KeyEvent> | undefined {
  return parseKeys(notation)?.flatMap(eventsFor);
}
