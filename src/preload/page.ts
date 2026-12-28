import { ipcRenderer } from "electron";
import type { PageCommand } from "../shared/rpc/page";
import type { ScrollCommand } from "../shared/schema/browser";
import { connectPage } from "./page-bridge";
import { inspectPage } from "./page-inspect";
import { pageMenu } from "./page-menu";

const UNTYPABLE = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

// tagName rather than instanceof: the preload runs in its own world, so the
// DOM constructors it sees need not be the ones that built these nodes.
function isEditable(node: Element | null): boolean {
  if (!node) return false;

  // SAFETY: the preload runs in its own world, so instanceof cannot be trusted;
  // the probed properties are optional and read with `=== true`.
  const element = node as HTMLElement & { disabled?: boolean; readOnly?: boolean; type?: string };

  if (element.disabled === true || element.readOnly === true) return false;

  switch (element.tagName) {
    case "TEXTAREA":
      return true;
    case "INPUT":
      return !UNTYPABLE.has((element.type ?? "text").toLowerCase());
    default:
      return element.isContentEditable === true;
  }
}

const LINE = 60;

function scroll(command: ScrollCommand): void {
  switch (command) {
    case "down":
      return scrollBy(0, LINE);
    case "up":
      return scrollBy(0, -LINE);
    case "half-down":
      return scrollBy(0, innerHeight / 2);
    case "half-up":
      return scrollBy(0, -innerHeight / 2);
    case "top":
      return scrollTo(0, 0);
    case "bottom":
      return scrollTo(0, document.scrollingElement?.scrollHeight ?? 0);
  }
}

let editable: boolean | null = null;
let lastDirty: boolean | null = null;
let focusTimer: number | undefined;
const menu = pageMenu(window, (intent) => client.send(intent));
const client = connectPage(ipcRenderer, receive, menu.install);

const inspect = inspectPage(
  () => ({ editable, dirty: lastDirty, hints: client.hints()?.state?.() ?? null }),
  () => (focusTimer === undefined ? [] : ["ReadFocusSoon"]),
);

function receive(command: PageCommand): void {
  const started = inspect === undefined ? 0 : performance.now();

  handle(command);
  inspect?.(command.event._tag, command.event, started);
}

function handle(command: PageCommand): void {
  const { event } = command;

  switch (event._tag) {
    case "BlurRequested":
      // SAFETY: activeElement is an Element; blur() exists on any focusable HTMLElement.
      (document.activeElement as HTMLElement | null)?.blur();
      reportFocus();

      return;
    case "TabUnloadCheckRequested":
      client.send({ _tag: "TabUnloadChecked", request: event.request, clean: lastDirty === false });

      return;
    case "ScrollRequested":
      return scroll(event.command);
    case "HintsShown":
    case "HintKeyPressed":
    case "HintsHidden":
      return client.hints()?.(command);
    case "ContextMenuChanged":
      return menu.receive(command);
  }
}

// A field can leave a form before it resets. Track the field without keeping detached nodes alive.
const edits = new WeakMap<Element, number>();
let editRevision = 0;
let dirtyCount = 0;

function reportEdits(): void {
  const started = inspect === undefined ? 0 : performance.now();
  const dirty = dirtyCount > 0;

  if (dirty === lastDirty) return;
  lastDirty = dirty;
  const report = { _tag: "EditsChanged" as const, dirty };

  client.send(report);
  inspect?.(report._tag, report, started);
}

function changed(event: Event): void {
  if (!event.isTrusted) return;
  const target = event.composedPath()[0];

  if (!(target instanceof Element)) return;

  if (!edits.has(target)) dirtyCount++;
  edits.set(target, ++editRevision);
  reportEdits();
}

function atDefault(field: Element, form: HTMLFormElement): boolean {
  if (field instanceof HTMLSelectElement) {
    if (field.form !== form) return false;
    const options = Array.from(field.options);

    if (field.multiple)
      return options.every((option) => option.selected === option.defaultSelected);
    const selected = options.findLastIndex((option) => option.defaultSelected);

    if (selected !== -1 || field.size > 1) return field.selectedIndex === selected;

    return field.selectedIndex === options.findIndex((option) => !option.matches(":disabled"));
  }

  if (
    !(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) ||
    field.form !== form
  )
    return false;

  if (field instanceof HTMLTextAreaElement)
    return field.value === field.defaultValue.replace(/\r\n?/g, "\n");

  if (field.type === "checkbox" || field.type === "radio")
    return field.checked === field.defaultChecked;

  // A fresh input lets Chromium apply the same type rules as a reset.
  const baseline = document.createElement("input");
  baseline.type = field.type;

  for (const name of ["min", "max", "step", "multiple"]) {
    const value = field.getAttribute(name);

    if (value !== null) baseline.setAttribute(name, value);
  }

  baseline.defaultValue = field.defaultValue;

  return field.value === baseline.value;
}

function reset(event: Event): void {
  const form = event.target;

  if (!event.isTrusted || !(form instanceof HTMLFormElement)) return;
  const revision = editRevision;

  const fields = Array.from(form.elements).filter((field) => edits.has(field));

  if (fields.length === 0) return;
  window.setTimeout(() => {
    if (event.defaultPrevented) return;

    for (const field of fields) {
      const edited = edits.get(field);

      if (edited === undefined || edited > revision || !atDefault(field, form)) continue;
      edits.delete(field);
      dirtyCount--;
    }

    reportEdits();
  });
}

// A custom editor can consume keystrokes or paste without changing the DOM.
function editorInput(event: Event): void {
  const target = event.composedPath()[0];

  if (!(target instanceof Element)) return;

  if (target.closest('canvas, [role="textbox"], [contenteditable="true"]')) changed(event);
}

document.addEventListener(
  "keydown",
  (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (event.key.length === 1 || ["Backspace", "Delete", "Enter"].includes(event.key))
      editorInput(event);
  },
  true,
);

document.addEventListener("paste", editorInput, true);

document.addEventListener("cut", editorInput, true);

document.addEventListener("drop", editorInput, true);

document.addEventListener("beforeinput", changed, true);

document.addEventListener("input", changed, true);

document.addEventListener("change", changed, true);

document.addEventListener("reset", reset, true);

function reportFocus(): void {
  const started = inspect === undefined ? 0 : performance.now();
  const next = isEditable(document.activeElement);

  if (next === editable) return;
  editable = next;
  const report = { _tag: "EditableChanged" as const, editable: next };

  client.send(report);
  inspect?.("FocusChanged", report, started);
}

document.addEventListener("focusin", reportFocus, true);

document.addEventListener(
  "focusout",
  () => {
    // Focusout fires before a move between two fields has finished.
    window.clearTimeout(focusTimer);
    focusTimer = window.setTimeout(() => {
      focusTimer = undefined;
      reportFocus();
    });
  },
  true,
);

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", reportFocus, { once: true });
} else {
  reportFocus();
}

window.addEventListener("pageshow", ({ isTrusted, persisted }) => {
  if (!isTrusted) return;

  if (persisted) {
    receive({ event: { _tag: "HintsHidden" } });
    receive({ event: { _tag: "ContextMenuChanged", menu: null } });
    client.reconnect();
    editable = null;
    lastDirty = null;
    reportFocus();
  }

  reportEdits();
});
