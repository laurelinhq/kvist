# Performance

`pnpm perf` measures Kvist's memory and responsiveness. It plays fixed
scenarios against an isolated Kvist and writes the numbers to a file, so two
commits can be compared. It is built on `pnpm drive` and uses the same lock
and session record.

## Run it

```sh
pnpm build                                # pnpm perf measures dist/, like pnpm drive
pnpm perf run                             # every scenario, 3 runs each, about 15–20 min
pnpm perf run --quick                     # startup, idle, tabs-10 and keys, once each
pnpm perf run --scenario heavy,keys --repeat 5
pnpm perf show .perf/results/<file>.json
pnpm perf compare <before.json> <after.json> [--changed] [--threshold 0.05]
pnpm perf list
```

Results go to `.perf/results/<time>-<commit>.json`. A results file holds
the environment (commit, dirty flag, OS, CPU, power source, and the Electron,
Chromium and Node versions), every run, and a summary per metric: median,
min, max and spread. Spread is `(max − min) / median`.

`compare` flags a headline metric when the runs of the two files do not
overlap, and the medians differ by more than the threshold and by more than
either file's spread. It never fails a build. Failing on a budget is KVI-97.

Headline metrics are listed in `HEADLINE` in `tools/perf/results.ts`:
memory, heaps, startup paints, key and completion times, load times, snapshot
bytes, and the leak counts. Every other metric is a trend, marked `~`. Maxima
and sub-millisecond timers swing so much between runs that three samples on
each side would flag some of them on almost every compare.

Event-loop delay is a trend too. Below a few milliseconds it follows the rest
of the machine's load: two sessions on one commit gave an idle p99 of 2.8 ms
and 1.3 ms. Check it against its budget instead.

To compare two commits, run both on the same machine, plugged in, with
nothing heavy running. Build each commit before you run it. Numbers from
different machines do not compare.

If a run is interrupted, `pnpm drive stop` cleans up what it left.

## What a run does

Each run of a scenario gets a fresh profile, so no run sees another's cache
or history. Pages come from a local server (`tools/perf/server.ts`), generated
from fixed seeds, so every run loads the same bytes and nothing goes to the
network.

Ad blocking is on, as for a user. The first run fetches the filter lists once
into `.perf/cache/adblocker-engine.bin` and copies the engine into each
profile. The results record the engine's SHA-256, so a list change shows up
when you compare. `--no-adblock` turns blocking off. Delete the cache file to
fetch new lists.

A locked screen stops Chromium from compositing, which skews paint times and
GPU memory. On macOS the runner waits while the screen is locked, and plays a
run again if the screen locked during it. Keep the display awake for a full
run, or it locks partway through and the run takes longer.

Memory is read after the scenario: settle, collect garbage in every process,
wait 3 s, then take the median of three samples 1 s apart.

## Perf mode

`pnpm perf` launches Kvist with `KVIST_PERF=1`, which turns agent mode into
perf mode (`src/main/agent/mode.ts`). Plain `pnpm drive` is unchanged.

- **Throttling stays on.** Agent mode turns off Chromium's background
  throttling so tests run in a covered window. That would make hidden tabs
  look free. Perf mode keeps only `disable-backgrounding-occluded-windows`,
  so a covered window still paints, and hidden tabs throttle as they would
  for a user.
- **Focus emulation only for the chrome's own documents**, so the omnibox
  can take typing. Tabs do not get it.
- **Lean inspectors.** Loops log tags and timings, but no Msg payloads and no
  changed paths. Those cost time on the thread being measured.
- **Probes on.** Main's probe (`src/main/agent/perf.ts`) and the chrome's
  paint watcher (`src/shared/perf/frames.ts`) record only in perf mode.
- Electron starts with `--js-flags=--expose-gc` and
  `--enable-precise-memory-info`.

The bridge answers `Perf`, `Processes`, `Gc` and `Trace` requests for the
runner.

## Scenarios

| Name           | What it does                                                    |
| -------------- | --------------------------------------------------------------- |
| `startup`      | Launch and wait for the first tab.                              |
| `idle`         | One blank tab, quiet for 5 s.                                   |
| `heavy`        | Open a generated heavy page: 10k nodes, 300 images, 1.5 MB JS.  |
| `tabs-10`      | Open 10 light pages, all but the last in the background.        |
| `tabs-50`      | The same with 50.                                               |
| `restore-50`   | Open 50 tabs, quit, relaunch, and answer yes to restoring.      |
| `history-100k` | Seed 100k history rows, then type two words in the omnibox.     |
| `keys`         | 200 × `j` on a long page in one burst, then 30 × `i` / `<Esc>`. |
| `churn-500`    | Open and close 500 tabs, 10 at a time.                          |

## Metrics

The unit follows the name: `*.count` and `*.messages` are counts, `memory.*`,
`heap.*` and `*.bytes` are bytes, everything else is milliseconds.

| Metric                                             | Meaning                                                                                                                                                                      |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `memory.total`                                     | Physical footprint of every Kvist process, shared pages counted once. macOS: `footprint`, what Activity Monitor shows. Linux: the sum of `Pss`. Never summed RSS.            |
| `memory.<kind>`                                    | The same, summed per kind: `main`, `gpu`, `network`, `utility`, `chrome`, `overlay`, `palette`, `setup`, `tab`, `renderer` (a renderer that shows none of these).            |
| `memory.tab.mean`                                  | `memory.tab` divided by the tab processes.                                                                                                                                   |
| `heap.main.used`, `heap.chrome.used`               | V8 heap in use after a collection.                                                                                                                                           |
| `eld.p50`, `eld.p99`, `eld.max`                    | Main's event-loop delay during the scenario, from `monitorEventLoopDelay`. Main's thread is Chromium's UI thread, so this is how long input and IPC can wait.                |
| `startup.*`                                        | Time from process start to: app ready, first config applied, window created, chrome loaded, chrome's first paint, first tab loaded.                                          |
| `keys.update.*`                                    | Time main's `update` took per `KeyPressed`.                                                                                                                                  |
| `keys.screen.*`                                    | From a key reaching `before-input-event` to the chrome's next paint after the mode change it causes. A lower bound: the compositor and the display add up to one more frame. |
| `loop.<loop>.update.*`, `loop.<loop>.cmd.*`        | Every `update` and Cmd in a loop, totalled. All tab pages count as one loop, `page`. A Cmd is timed from start to end, so a Cmd that sleeps or waits counts its wait.        |
| `ipc.<surface>.<in\|out>.*`                        | Messages and structured-clone bytes on that surface's port. `snapshot` is the `Chunk` part of `out`: state pushed by `Subscribe`.                                            |
| `adblock.beforeRequest.*`, `adblock.blocked.count` | Time in the blocker's request hook on main, and how many requests it blocked.                                                                                                |
| `completion.omnibox.*`, `history.search.*`         | Time to answer one omnibox query, and the history search inside it.                                                                                                          |
| `hidden.*`                                         | In a background tab: whether it reports `visible` (want 0), frames painted in 1 s (want 0), and 10 ms timer ticks in 2 s (throttled: a few, unthrottled: about 200).         |
| `*.delta.*`                                        | `churn-500` only: the change from before the churn to after it.                                                                                                              |

## Traces

`pnpm perf run --trace` saves a Chromium trace of each scenario's first run
to `.perf/traces/<scenario>-<launch>.pftrace`, in Perfetto's protobuf
format. A scenario that relaunches Kvist writes one file per launch. Open
them in [Perfetto](https://ui.perfetto.dev).

## Baselines

<!-- Filled in from the first full runs; see the section below. -->
