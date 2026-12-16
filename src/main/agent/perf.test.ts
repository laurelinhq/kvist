import { expect, test } from "vite-plus/test";
import { addTraffic, type Traffic, trafficTag } from "./perf";

const messageWithTag = (_tag: string) => ({ _tag });

test("keeps RPC transport tags distinct so snapshot accounting still works", () => {
  expect(trafficTag(messageWithTag("Request"))).toBe("Request");
  expect(trafficTag(messageWithTag("Chunk"))).toBe("Chunk");
  expect(trafficTag(messageWithTag("Exit"))).toBe("Exit");
});

test("groups unknown RPC tags in a single bucket regardless of length or name", () => {
  const unknown = ["unrecognised", "constructor", "long".repeat(10_000)];

  expect(unknown.map((tag) => trafficTag(messageWithTag(tag)))).toEqual([
    "(unknown)",
    "(unknown)",
    "(unknown)",
  ]);
  expect(trafficTag(null)).toBe("(untagged)");
});

test("inbound accounting does not serialize the payload", () => {
  const count: Traffic = { messages: 0 };

  addTraffic(count, "in", { unencodable: Symbol() });
  expect(count).toEqual({ messages: 1 });
});

test("outbound accounting still measures bytes", () => {
  const count: Traffic = { messages: 0 };

  addTraffic(count, "out", messageWithTag("Chunk"));
  expect(count.messages).toBe(1);
  expect(count.bytes).toBeGreaterThan(0);
});
