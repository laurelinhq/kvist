// Memory as the OS counts it, read from outside Kvist. macOS: physical
// footprint, the number Activity Monitor shows. Linux: proportional set size,
// which splits shared pages between the processes that map them.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface MemoryReading {
  /** Bytes per PID. A PID the OS would not read is missing. */
  readonly perProcess: ReadonlyMap<number, number>;
  /** Bytes for all of them, shared pages counted once. */
  readonly total: number;
  /** What it means: `footprint` or `pss`. */
  readonly method: "footprint" | "pss";
}

interface FootprintJson {
  readonly processes?: ReadonlyArray<{ readonly pid?: unknown; readonly footprint?: unknown }>;
  readonly "total footprint"?: unknown;
}

/** Reads the JSON that `footprint -f bytes -j` writes. */
export function parseFootprint(text: string): MemoryReading {
  // SAFETY: every field is checked below before it is used.
  const json = JSON.parse(text) as FootprintJson;
  const perProcess = new Map<number, number>();

  for (const process of json.processes ?? []) {
    if (typeof process.pid === "number" && typeof process.footprint === "number") {
      perProcess.set(process.pid, process.footprint);
    }
  }

  const total = json["total footprint"];

  return {
    perProcess,
    total: typeof total === "number" ? total : [...perProcess.values()].reduce((a, b) => a + b, 0),
    method: "footprint",
  };
}

/** The `Pss` line of `/proc/<pid>/smaps_rollup`, in bytes. */
export function parseSmapsRollup(text: string): number | undefined {
  const match = /^Pss:\s+(\d+)\s+kB$/m.exec(text);

  return match === null ? undefined : Number(match[1]) * 1024;
}

function readFootprint(pids: ReadonlyArray<number>): MemoryReading {
  const dir = mkdtempSync(join(tmpdir(), "kvist-perf-fp-"));
  const out = join(dir, "footprint.json");

  try {
    const args = ["-f", "bytes", "-j", out, ...pids.flatMap((pid) => ["-p", String(pid)])];
    const result = spawnSync("footprint", args, { encoding: "utf8" });

    if (result.status !== 0) throw new Error(`footprint failed: ${result.stderr.trim()}`);

    return parseFootprint(readFileSync(out, "utf8"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function readPss(pids: ReadonlyArray<number>): MemoryReading {
  const perProcess = new Map<number, number>();

  for (const pid of pids) {
    try {
      const pss = parseSmapsRollup(readFileSync(`/proc/${pid}/smaps_rollup`, "utf8"));

      if (pss !== undefined) perProcess.set(pid, pss);
    } catch {
      // Gone between listing and reading.
    }
  }

  return {
    perProcess,
    total: [...perProcess.values()].reduce((a, b) => a + b, 0),
    method: "pss",
  };
}

export function readMemory(pids: ReadonlyArray<number>): MemoryReading {
  if (process.platform === "darwin") return readFootprint(pids);

  if (process.platform === "linux") return readPss(pids);
  throw new Error(`pnpm perf cannot read memory on ${process.platform} yet`);
}
