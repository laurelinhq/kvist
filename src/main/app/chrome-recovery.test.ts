import { expect, test } from "vite-plus/test";
import { ChromeRecovery } from "./chrome-recovery";

test("one reload per crash, no retry while recovering or closing", () => {
  const recovery = new ChromeRecovery();

  recovery.connected(1);
  expect(recovery.claim(2)).toBe(true);
  expect(recovery.reconnecting).toBe(true);
  expect(recovery.claim(40000)).toBe(false);
  recovery.connected(40001);
  expect(recovery.reconnecting).toBe(false);
  expect(recovery.claim(40002)).toBe(false);
  expect(recovery.claim(70002)).toBe(true);
  recovery.close();
  expect(recovery.reconnecting).toBe(false);
  recovery.connected(70003);
  expect(recovery.claim(120000)).toBe(false);
});
