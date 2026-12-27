import { expect, test } from "vite-plus/test";
import { hintKey } from "./hints";

const labels = ["aa", "as", "sa"];

test("a partial match dims the other hint labels", () => {
  expect(hintKey(labels, "", "a")).toEqual({ action: "dim", typed: "a" });
});

test("only a full match activates a hint", () => {
  expect(hintKey(labels, "", "s")).toEqual({ action: "dim", typed: "s" });
  expect(hintKey(labels, "a", "s")).toEqual({ action: "activate", label: "as" });
});

test("a valid key with no match dismisses hints", () => {
  expect(hintKey(labels, "a", "l")).toEqual({ action: "dismiss" });
});

test("backspace broadens the match and other keys do not change it", () => {
  expect(hintKey(labels, "a", "Backspace")).toEqual({ action: "dim", typed: "" });
  expect(hintKey(labels, "a", "Shift")).toEqual({ action: "ignore" });
});
