import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { Request } from "../../src/main/agent/protocol.ts";
import { request } from "./session.ts";

const testBridge = async (reply: string, run: (socket: string) => Promise<void>): Promise<void> => {
  const dir = mkdtempSync(join(tmpdir(), "kv-drive-"));
  const socket = join(dir, "test.sock");
  const server = createServer((client) => client.once("data", () => client.end(reply)));

  try {
    await new Promise<void>((ready, failed) => {
      server.once("error", failed);
      server.listen(socket, ready);
    });
    await run(socket);
  } finally {
    await new Promise<void>((closed) => server.close(() => closed()));
    rmSync(dir, { recursive: true, force: true });
  }
};

test("a bridge reply without a full line rejects on close", async () => {
  await testBridge('{"ok":true', async (socket) => {
    await expect(request(socket, Request.cases.Targets.make({}))).rejects.toThrow(
      "without a complete reply",
    );
  });
});

test("a full bridge reply stays successful when the peer closes", async () => {
  await testBridge('{"ok":true,"value":null}\n', async (socket) => {
    await expect(request(socket, Request.cases.Targets.make({}))).resolves.toEqual({
      ok: true,
      value: null,
    });
  });
});
