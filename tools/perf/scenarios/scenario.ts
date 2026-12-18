import type { Kvist } from "../kvist.ts";
import type { Metrics } from "../results.ts";

export interface LaunchRequest {
  /** Extra `config.toml` lines, after the run's own. */
  readonly config?: string;
  /** Writes into the new profile before Electron starts. */
  readonly seed?: (dir: string) => void;
}

/** What a scenario gets from the runner. The runner stops whatever it launched. */
export interface RunContext {
  readonly launch: (request?: LaunchRequest) => Promise<Kvist>;
}

export interface Scenario {
  readonly name: string;
  readonly summary: string;
  /** Part of `pnpm perf run --quick`. */
  readonly quick: boolean;
  /** Part of `pnpm perf check`. Other scenarios run only with `--timing`. */
  readonly check: boolean;
  readonly run: (context: RunContext) => Promise<Metrics>;
}

/** Vim keys, for scenarios that press them. */
export const VIM_CONFIG = '[input]\nmode = "vim"\n';
