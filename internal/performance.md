# Performance

`pnpm perf` measures Kvist's memory and responsiveness. It plays fixed
scenarios against an isolated Kvist and writes the numbers to a file, so two
commits can be compared. It is built on `pnpm drive` and uses the same lock
and session record.

## Run it

```sh
pnpm build                                # pnpm perf measures dist/, like pnpm drive
pnpm perf run                             # every scenario, 3 runs each, about 25 min
pnpm perf run --quick                     # startup, idle, tabs-10 and keys, once each
pnpm perf run --scenario heavy,keys --repeat 5
pnpm perf show .perf/results/<file>.json
pnpm perf compare <before.json> <after.json> [--changed] [--threshold 0.05]
pnpm perf list
pnpm perf check                           # fail when a budget is broken, about 1.5 min
pnpm perf check --static                  # bundle sizes and query plans, in seconds
pnpm perf check --timing                  # the timing and leak budgets too, about 30 min
```

Results go to `.perf/results/<time>-<commit>.json`. A results file holds
the environment (commit, dirty flag, OS, CPU, power source, and the Electron,
Chromium and Node versions), every run, and a summary per metric: median,
min, max and spread. Spread is `(max − min) / median`.

`compare` flags a headline metric when the runs of the two files do not
overlap, and the medians differ by more than the threshold and by more than
either file's spread. It never fails a build. [Budgets](#budgets) do: use
`pnpm perf check` for that.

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

While a run owns the Drive session, `pnpm drive` rejects `keys`, `dispatch`,
`eval` and `raise`. The bridge also checks that these requests come from the
runner. Read-only inspection still works. If shutdown or profile cleanup
fails, the attempt fails and the command exits nonzero. After perf exits,
`pnpm drive stop` can clean up what it left.

## What a run does

Each run of a scenario gets a fresh profile, so no run sees another's cache
or history. Pages come from a local server (`tools/perf/server.ts`), generated
from fixed seeds, so every run loads the same bytes and nothing goes to the
network.

Ad blocking is on, as for a user. The first run fetches the filter lists once
into `.perf/cache/adblocker-engine.bin`. The runner publishes the cache only
after Kvist attaches the fetched engine. The download runs in the background,
so the runner waits for the file and matching active hash. For each launch it
checks that the blocker matches the pinned SHA-256, or that it is off when you
pass `--no-adblock`. If the engine no longer matches, delete the cache file
to fetch new lists for the next run.

A locked screen stops Chromium from compositing, which skews paint times and
GPU memory. On macOS the runner checks the lock state every five seconds.
It waits while locked and repeats a run if it sees a lock. A lock and unlock
between checks can go unnoticed, so keep the display awake for a full run.

Memory is read after the scenario: settle, collect garbage in every process,
wait 3 s, then take the median of three samples 1 s apart.

## Perf mode

`pnpm perf` launches Kvist with `KVIST_PERF=1`, which turns agent mode into
perf mode (`src/main/agent/mode.ts`). Plain `pnpm drive start` keeps standard
agent behavior even if the shell has `KVIST_PERF=1`.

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
runner. A loading or unresponsive loop is reported as unavailable; the
other loops still contribute to the sample. A loop that missed a reset stays
out of that window so older timings cannot leak into it. The results count
sampled and unavailable loops by kind under `loop.*.sampled.count` and
`loop.*.unavailable.count`. Both `show` and `compare` call out partial samples.
The key-to-screen probe records timestamps and expected modes for its two
toggle keys, not raw keystrokes. If chrome cannot report paints, the results
record `keys.screen.unavailable.count` instead of counting missed paints.
IPC accounting groups unknown message tags in one bucket so the probe does
not retain those strings.

## Scenarios

| Name           | What it does                                                      |
| -------------- | ----------------------------------------------------------------- |
| `startup`      | Launch and wait for the first tab.                                |
| `idle`         | One blank tab, quiet for 5 s.                                     |
| `heavy`        | Open a generated heavy page: 10k nodes, 300 images, 1.5 MB JS.    |
| `tabs-10`      | Open 10 light pages, all but the last in the background.          |
| `tabs-50`      | The same with 50.                                                 |
| `tab-events`   | Retitle one live tab 500 times at each of 10, 50 and 200 tabs.    |
| `restore-50`   | Open 50 tabs, quit, relaunch, and run `:session.restore`.         |
| `history-100k` | Seed 100k history rows, then type two words in the omnibox.       |
| `keys`         | 200 × `j` on a long page in one burst, then 30 × `i` / `<Esc>`.   |
| `churn-500`    | Open and close 500 tabs, 10 at a time.                            |
| `ui-overlay`   | Type `z` at the command line, dismiss the suggestions and repeat. |
| `ui-palette`   | Summon the floating URL bar with `o`, dismiss it and repeat.      |
| `ui-setup`     | Open setup, cancel and repeat.                                    |

After timing `history-100k`, the runner searches for the last seeded URL by
its unique number. The run fails unless the omnibox returns that URL as a
history suggestion. An empty index cannot pass by answering quickly.

Before measuring `restore-50`, the runner checks that Kvist saved the tab order
and selection on quit. A missing or mismatched snapshot fails the scenario
before relaunch. The fixture closes the initial homepage before saving so the
session has exactly 50 tabs. The restored tabs replace the homepage the
relaunch opened. After restore it checks the order, selection,
49 dormant tabs, one tab view creation and a single live tab target. Count
views rather than renderer processes: several views can share one process.

### Tab patches (KVI-96)

Run `pnpm perf run --scenario tab-events,tabs-10,restore-50 --repeat 3`.
The table shows medians of three runs per build on the same M1 Max (64 GB,
Electron 45.6.1), with ad blocking on.

| Tabs | Bytes per title change, before | After | Main dispatch p99, before |    After |
| ---: | -----------------------------: | ----: | ------------------------: | -------: |
|   10 |                          1,511 |    92 |                  0.121 ms | 0.046 ms |
|   50 |                          7,318 |    92 |                  0.145 ms | 0.021 ms |
|  200 |                         29,341 |    92 |                  0.300 ms | 0.034 ms |

`tab-events` grows the session with lazy restore. It keeps the same target
and alternates two equal-length titles. After warm-up, it resets the probes
and checks that main sent and chrome handled 500 updates and that the final
title matches. The byte count sizes each outgoing tab event separately with
V8 serialization, excluding RPC framing. The spread across sizes must be zero.

`tabs.200.dispatch.p99` has a 1 ms budget on `macos-m1-max-64gb`. It times the
synchronous store call, including projections and command start, not Drive
decoding or later delivery. The earlier build ran projections on separate
fibers. This is not a measure of time to paint.

`ipc.chrome.snapshot.bytes` still counts whole subscription chunks, including
patches and non-tab events. Opening ten pages fell from 65.8 to 6.6 KB;
restoring 50 tabs fell from 32.8 to 10.1 KB.

### Shared UI renderer (KVI-90)

Run `pnpm perf run --scenario ui-overlay,ui-palette,ui-setup --repeat 3`.
Each run uses a fresh profile. At each stage the runner collects garbage,
waits one second, then takes three physical footprint samples 250 ms apart.
It counts each OS PID once and checks that the expected UI roles share one
nonzero PID. A separate layout-switch check found all four roles together
and the tabs in separate processes.

Medians on the same Mac, Electron 45.6.1, before → after. Each cell below
shows **chrome alone / all UI renderers** in MB. GPU and tabs are separate.

| Surface    | Untouched idle            | Visible                   | After closing             |
| ---------- | ------------------------- | ------------------------- | ------------------------- |
| Completion | 36.3 / 36.3 → 35.1 / 35.1 | 37.0 / 62.1 → 38.2 / 38.2 | 37.1 / 62.4 → 38.4 / 38.4 |
| Palette    | 33.3 / 33.3 → 32.8 / 32.8 | 33.4 / 56.8 → 34.8 / 34.8 | 33.5 / 57.0 → 34.9 / 34.9 |
| Setup      | 36.0 / 36.0 → 35.3 / 35.3 | 36.2 / 61.8 → 38.8 / 38.8 | 36.3 / 36.3 → 38.8 / 38.8 |

Previously, each open surface used two UI processes including chrome.
Completion and palette kept both after closing. Setup released its second
process. Now every stage uses one UI process. Retaining the hidden setup
document costs 2.5 MB more than closing it used to.

The GPU process measured **200.5 → 263.5 MB** with the palette visible
and **163.0 → 157.0 MB** after closing. With setup visible it measured
158.3 → 274.3 MB, and with completion visible, 193.0 → 219.4 MB.
These are whole-process readings. Visible palette GPU spread was 34%
before and 16% after. The UI savings alone don't establish a reduction in
total browser memory.

Open times include the Drive request through the first post-paint task
for the expected content in the child document. Loading the HTML or
settling the loop alone doesn't count. The current runner calibrates the
child's clock after the paint so it can compare the timestamp with the
runner's request. The table records the original comparison, before this
calibration was added.

| Surface    | First open (ms) | Reopen (ms) |
| ---------- | --------------- | ----------- |
| Completion | 342 → 51.43     | 6.58 → 5.99 |
| Palette    | 158 → 27.03     | 1.80 → 4.41 |
| Setup      | 139 → 50.36     | 125 → 16.26 |

First opens got faster across all three surfaces. A warm palette took
2.61 ms longer. These are trends, not new budget limits.

## Metrics

The unit follows the name: `*.count` and `*.messages` are counts, `memory.*`,
`heap.*` and `*.bytes` are bytes, everything else is milliseconds. `pnpm perf`
prints a megabyte as 1024 × 1024 bytes, and so does this page.

| Metric                                                                | Meaning                                                                                                                                                                                      |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `memory.total`                                                        | Physical footprint of every Kvist process, shared pages counted once. macOS: `footprint`, what Activity Monitor shows. Linux: the sum of `Pss`. Never summed RSS.                            |
| `memory.<kind>`                                                       | The same, summed per kind: `main`, `gpu`, `network`, `utility`, `chrome`, `overlay`, `palette`, `setup`, `tab`, `renderer` (a renderer that shows none of these).                            |
| `memory.tab.mean`                                                     | `memory.tab` divided by the tab processes.                                                                                                                                                   |
| `heap.main.used`, `heap.chrome.used`                                  | V8 heap in use after a collection.                                                                                                                                                           |
| `eld.p50`, `eld.p99`, `eld.max`                                       | Main's event-loop delay during the scenario, from `monitorEventLoopDelay`. Main's thread is Chromium's UI thread, so this is how long input and IPC can wait.                                |
| `startup.*`                                                           | Time from process start to: app ready, first config applied, window created, chrome loaded, chrome's first paint, first tab loaded.                                                          |
| `keys.update.*`                                                       | Time main's `update` took per `KeyPressed`.                                                                                                                                                  |
| `keys.screen.*`                                                       | From a key reaching `before-input-event` to the chrome's next paint after the mode change it causes. A lower bound: the compositor and the display add up to one more frame.                 |
| `loop.<loop>.update.*`, `loop.<loop>.cmd.*`, `loop.<loop>.dispatch.*` | Updates, commands and synchronous dispatches, totalled separately. All tab pages count as one loop, `page`. A Cmd is timed from start to end, so a Cmd that sleeps or waits counts its wait. |
| `ipc.<surface>.<in\|out>.*`                                           | Message counts in both directions. Only outgoing payloads are sized; the probe does not reserialize renderer input. `snapshot` counts all outgoing `Subscribe` chunks.                       |
| `adblock.beforeRequest.*`, `adblock.blocked.count`                    | Time in the blocker's request hook on main, and how many requests it blocked or redirected.                                                                                                  |
| `adblock.headersReceived.*`, `adblock.cosmetics.*`                    | Time and call counts for document headers and cosmetic rule matching on main.                                                                                                                |
| `completion.omnibox.*`, `history.search.*`                            | Time to answer one omnibox query, and the history search inside it.                                                                                                                          |
| `hidden.*`                                                            | In a background tab: whether it reports `visible` (want 0), frames painted in 1 s (want 0), and 10 ms timer ticks in 2 s (throttled: a few, unthrottled: about 200).                         |
| `*.delta.*`                                                           | `churn-500` only: the change from before the churn to after it.                                                                                                                              |

## Traces

`pnpm perf run --trace` saves Chromium traces for the first repetition of each
scenario. Open them in [Perfetto](https://ui.perfetto.dev). Kvist writes the trace
inside its private profile. The runner copies it to
`.perf/traces/run-*/<scenario>-attempt-<attempt>-<launch>.pftrace`.

Each retry gets its own attempt number, and a relaunch gets a separate file.
The results list only the trace files for the attempt whose measurements were
kept. If a trace for that attempt cannot be saved, the results keep the
measurements, report the error, and the command exits with status 1.

## Baselines

The first baselines came from two full runs (`pnpm perf run`, 3 runs per
scenario) on commit `69911e8`. The values below are medians of all six runs.
They were taken on an Apple M1 Max with 64 GB of RAM, macOS 27.2, on AC
power, with Electron 45.6.1 (Chromium 156) and ad blocking on. They hold for
that machine only. Run your own baseline before you compare.

| Scenario       | Metric                          |                                 Baseline |
| -------------- | ------------------------------- | ---------------------------------------: |
| `startup`      | `startup.chrome-first-frame`    |                                  1180 ms |
| `startup`      | `startup.first-tab-loaded`      |                                  1354 ms |
| `idle`         | `memory.total`                  |                                   292 MB |
| `idle`         | `memory.main`                   |                                   121 MB |
| `idle`         | `memory.gpu`                    |                                   102 MB |
| `idle`         | `memory.chrome`                 |                                    34 MB |
| `idle`         | `memory.tab` (the new-tab page) |                                    30 MB |
| `idle`         | `memory.network`                |                                   7.2 MB |
| `idle`         | `eld.p99`                       |                                  1.36 ms |
| `heavy`        | `heavy.load`                    |                                  2085 ms |
| `heavy`        | `memory.tab`                    |                                   199 MB |
| `heavy`        | `adblock.beforeRequest.p99`     |                                  0.26 ms |
| `heavy`        | `adblock.beforeRequest.total`   |                  8.1 ms for 309 requests |
| `tabs-10`      | `memory.total`                  |                                   532 MB |
| `tabs-10`      | `memory.tab.mean`               |                                    23 MB |
| `tabs-10`      | `hidden.*`                      | `hidden`, 0 frames, 3 timer ticks in 2 s |
| `tabs-50`      | `memory.total`                  |                                  1490 MB |
| `tabs-50`      | `memory.tab.mean`               |                                    22 MB |
| `tabs-50`      | `memory.main`                   |                                   214 MB |
| `tabs-50`      | `ipc.chrome.snapshot.bytes`     |                                   1.4 MB |
| `tabs-50`      | `eld.p99`                       |                                  3.82 ms |
| `restore-50`   | `restore.load`                  |                                  3323 ms |
| `restore-50`   | `eld.max`                       |                                   114 ms |
| `history-100k` | `completion.omnibox.p50`        |                                  20.2 ms |
| `history-100k` | `completion.omnibox.p99`        |                                  51.4 ms |
| `history-100k` | `eld.p99`                       |                                  18.6 ms |
| `keys`         | `keys.update.p99`               |                                  0.03 ms |
| `keys`         | `keys.screen.p50`               |                                  1.60 ms |
| `keys`         | `keys.screen.p99`               |                                  21.1 ms |
| `churn-500`    | `memory.delta.main`             |                                   +17 MB |
| `churn-500`    | `memory.delta.chrome`           |                                  +9.6 MB |
| `churn-500`    | `heap.delta.main.used`          |                                  +4.3 MB |
| `churn-500`    | `webContents.delta.count`       |                                        0 |

What the first numbers show:

- **Hidden tabs are throttled.** A tab hidden with `setVisible(false)`
  reports `hidden`, paints nothing, and runs a 10 ms timer about once a
  second.
- **Eager restore blocked main for about 110 ms.** It created every saved tab
  view in one go. See the [lazy restore measurements](#lazy-restore-kvi-88).
- **Completion blocks main.** With 100k history rows, a query takes 20 ms at
  the median and 51 ms at worst. All of it is `history.search`: SQLite runs on
  main's thread, so typing raises the event-loop p99 to 18.6 ms. See the
  [indexed history measurements](#indexed-history-kvi-94).
- **Full snapshots grew with the strip.** Opening 50 tabs sent 1.4 MB to
  chrome. See the [tab patch measurements](#tab-patches-kvi-96).
- **Main is the largest fixed cost.** At idle, main uses 121 MB, more than
  the GPU process. Most of it is Node, the app code and the ad-block engine.
  This has not been broken down yet.
- **Churn leaves some growth.** After opening and closing 500 tabs, every
  webContents and process is gone, but main grows by about 17 MB and the
  chrome by about 10 MB. Main's JS heap grows by 4.3 MB. This is worth a
  longer run to tell a slow leak from caches that settle.
- **Key-to-screen p99 is above one frame.** The median is 1.6 ms. The slowest
  key of 60 takes about 20 ms.
- **The GPU process depends on the display.** A later run of `idle` on the same
  Mac measured 322 MB in total, not 292 MB. Main (121 MB), the chrome (32 MB)
  and the tab (28 MB) matched the baseline. The GPU process went from 102 MB
  to 135 MB. The budgets name each process for this reason.

## Lazy restore (KVI-88)

Medians from three runs of `restore-50,heavy` on the same Mac, before and
after KVI-88. The original fixture restored the homepage as well as the
50 test pages. The new one restores exactly 50 pages. The baseline's
restore times varied by 42.7%, so treat the time change as directional.

| Metric                               | Eager baseline | Lazy restore |
| ------------------------------------ | -------------: | -----------: |
| Restore total memory                 |     1,449.1 MB |     294.6 MB |
| Restore tab memory                   |     1,066.7 MB |      22.5 MB |
| Restore load time                    |       3,357 ms |     2,089 ms |
| Restore maximum main-loop delay      |         108 ms |     11.62 ms |
| Restore webContents including chrome |             52 |            2 |
| Heavy page total memory              |       537.2 MB |     537.1 MB |
| Heavy page load time                 |       2,079 ms |     2,083 ms |
| Heavy page maximum main-loop delay   |       38.54 ms |     43.84 ms |

The Electron 45 probe measured 828 bytes of base64 page state on the heavy
fixture and 470,512 bytes on a form with 1,000 populated fields. Capturing
and serializing the form history took about 1.5–3.5 ms. The edit appeared
in the three-second sample, not the 500 ms sample. We cap serialized
history at 2 MiB per tab and skip unloading if capture fails.

In a hidden window outside Drive, DevTools and the debugger stayed
attached together in both opening orders. Do not rely on that: Electron
also permits a debugger detach when DevTools opens. The freezer skips
inspected views and never detaches a debugger it did not attach.

## Indexed history (KVI-94)

Medians from three runs of `history-100k` on the same Mac before and after
indexing, starting from `1b34237`. Both versions ran SQLite on main.

| Metric                    | Visit log | Indexed URLs |
| ------------------------- | --------: | -----------: |
| Completion p50            |  21.14 ms |      0.55 ms |
| Completion p99            |  58.01 ms |      1.39 ms |
| Main event-loop delay p99 |  19.07 ms |      1.90 ms |
| Maximum main-loop delay   |  58.52 ms |      4.55 ms |

The visit log keeps every visit. Triggers maintain one row per URL with the
latest title, visit time and count. For three or more characters, search
checks the newest 256 URLs first. If they fill the list, there is no need to
sort every match. Otherwise, FTS5 finds candidates across all URLs and titles
using trigrams. Shorter queries walk the recency index until the list fills.
A rare short query can still read every URL.

The typing benchmark excludes setup. In a separate Node SQLite probe with
100k distinct URLs from the same fixture, the initial index build took
about 1.1 s and grew the database from 11 to 50 MB.

History search has its own migration ledger. If its schema or backfill
does not fit, the core database still opens. The triggers and readiness
marker belong to the connection. A failed indexed write rolls back and
retries once, changing only the visit log on disk. This does not reclaim
space the index already occupies. If the disk cannot fit the log write
itself, the visit or title is lost.

Each launch checks the indexed visit counts and latest titles against the
log before enabling suggestions. This costs a scan at startup, but detects
missed visits and title changes without a persistent marker. Kvist rebuilds
a stale index before using it.

## Ad blocking (KVI-95)

Five `startup,heavy` runs before and after on the same Mac, with Electron
45.6.1 and the same cached engine (`60ecdf7894e0…`). The table shows medians.

| Metric                                                        |   Before |    After |
| ------------------------------------------------------------- | -------: | -------: |
| Response-header calls per heavy page                          |      304 |        1 |
| Cosmetic match calls per heavy page                           |        3 |        1 |
| Combined main time in the request, header and cosmetic probes |  9.56 ms |  9.58 ms |
| Heavy page load                                               | 2,094 ms | 2,081 ms |
| First chrome frame                                            | 1,105 ms | 1,043 ms |

The first heavy load did not show a reduction in combined probe time. The
first header and cosmetic match cost more than on later pages. Opening the
same page five times in one profile and dropping the first load reduced the
median combined time from 3.83 ms to 2.94 ms (23%). On both builds, the server
received none of the five ad-like requests and still served the other assets.

A separate fixture held the first list download open. Drive was ready in
3.2 s with no cache or active engine. A second fixture started with a stale
cache and verified that Kvist switched to the new engine and matching file.

## Budgets

For each child, the bundle check follows the Vite manifest from both its
HTML and the lazy Svelte component. It counts the child's styles but skips
JavaScript dependencies already loaded by chrome.

A budget is a limit on one number. `tools/perf/budgets.json` holds all of them,
and `pnpm perf check` fails when one is broken. CI runs the check on every
pull request. The output names each broken budget with its value and its
limit.

### Kinds

| Kind      | What it limits                                                       | When it fails                                                            |
| --------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `bundle`  | Bytes of a built file or document, including imports and styles.     | Over `max`.                                                              |
| `count`   | A count from a scenario, such as `webContents.count`.                | Over `max`. A `platforms` entry replaces `max` on one platform.          |
| `bytes`   | A byte count that moves a little, such as an IPC payload.            | Over `max` plus its tolerance (2 % unless the budget says otherwise).    |
| `machine` | A timing or memory number.                                           | Every run is over `max`, on the named machine, in a `--timing` run only. |
| `query`   | Full-table scans in one repository statement's `EXPLAIN QUERY PLAN`. | More scans than `max`. New operations start with a zero-scan budget.     |

Counts are the same on every run, and the same on macOS and Linux, so they
gate on every machine. A few byte counts differ by platform and carry a
`platforms` value. Timing and
memory depend on the machine. A `machine` budget names a profile, such as
`macos-m1-max-64gb`, matched on platform, CPU and memory. On any other
machine it is reported and never fails. A run set fails only when every run
is over, so one slow run cannot fail a build.

### Run it

| Command                    | Runs                                                                                    | Time    |
| -------------------------- | --------------------------------------------------------------------------------------- | ------- |
| `pnpm perf check --static` | Bundle sizes and query plans. Electron does not start.                                  | seconds |
| `pnpm perf check`          | The above, then `startup`, `idle`, `tabs-10`, `tab-events`, `restore-50`, `keys`, once. | 1.5 min |
| `pnpm perf check --timing` | Every scenario a budget names, 3 runs each. Machine budgets gate.                       | 30 min  |

`pnpm build` first: the check measures `dist/`. Other options:
`--results <file>` checks a results file from `pnpm perf run`, `--no-adblock`
turns ad blocking off, `--json <file>` writes the verdicts,
`--save-results <file>` also keeps the scenario results, and
`--base <ref>` reports budget changes against the JSON catalog in that Git
revision. It does not run code from the revision.

Without `--timing`, a `machine` budget shows `report` with its number. Only a
`--timing` run on the named machine gates on it.

A budget whose scenario did not play shows `not run` and does not fail.
The default check runs every scenario with a count or byte budget unless the
budget sets `timingOnly`. Run `--timing` to include `churn-500` and the machine
budgets. The check fails if a required scenario or metric is missing.

### Waivers

A budget that is broken today carries a waiver, `{ issue, ceiling }`. `max`
stays the goal. The check fails only above `ceiling`, so a broken number
cannot get worse. When every run meets `max`, the waiver is `STALE` and the
check fails until you remove it. Remove it in the change that fixes the
number.

The KVI-96 timing run met the 16.7 ms `keys.screen.p99` goal in all three
runs, so the KVI-98 waiver no longer applies.

### Page preload (KVI-89)

The build measured below cut the page preload from 168,421 to 5,917 bytes.
Hints and the context menu are separate scripts. Tabs that never use them do
not load them.

The table reports the median and range from three fresh profiles per variant.
The baseline was `f2a96a1` with measurement probes only. Runs used an Apple M1
Max on battery, macOS 27.3.1, Electron 45.6.1 and Chromium 156.0.8078.129, with
ad blocking off. Heap and footprint are for a local blank-tab renderer. The
new and no-preload runs wait for the tab to finish loading before collecting
garbage. The original baseline did not verify that wait. Readiness is the
first animation callback after DOM readiness. Hint timing is from the key
reaching main to the first animation callback with labels in the page.

| Measure                            |         Old preload |         New preload |          No preload |
| ---------------------------------- | ------------------: | ------------------: | ------------------: |
| Blank-tab V8 heap (MiB)            |    1.64 (1.64–1.64) |    0.74 (0.74–0.74) |    0.43 (0.43–0.43) |
| Blank-tab physical footprint (MiB) | 19.38 (19.33–19.42) | 18.06 (18.03–18.09) | 17.14 (17.11–17.16) |
| Navigation to ready (ms)           |    88.1 (81.9–89.1) |   77.4 (77.3–103.5) |    90.8 (78.0–90.9) |
| First hint (ms)                    |       4.0 (3.8–4.5) |      9.1 (8.3–20.2) |                   — |
| Repeat hint (ms)                   |       1.0 (0.8–1.7) |       0.5 (0.5–0.7) |                   — |

The first hint pays for the script load. The page-ready ranges overlap, so the
three runs do not establish a reliable change in load time. The `keys`
scenario verified all 200 scrolls in two command transfers.

Run `node tools/perf/page-preload.ts` after building, then repeat with
`--no-preload` for the control. Save stdout to compare runs. The Chrome
comparison is outstanding: the extension did not load in the isolated Chrome
test profile. Do not compare against plain Chrome as a substitute.

### Raising a budget

A number may improve freely. To make a budget easier to meet, change its
`max`, its tolerance, a platform value or its waiver in `budgets.json`, and
rewrite its `why` in the same diff. The performance job summary lists raised
and removed budgets. For a removed budget, it shows the reason for the old
limit. Agents need the user's approval to raise or remove a budget.

### Query plans

`src/main/db/query-plans.test.ts` calls every method of every repository and
runs `EXPLAIN QUERY PLAN` on each statement it sent. A repository member with
no call or no budget fails the test. List new operations in the zero-scan
group in `tools/perf/budgets.json`, so comparisons with main include their
limits. A statement that reads a whole table on purpose gets a `query` budget with
`max: 1` and a `why`. Only `src/main/db` may import the SQLite driver.

### CI

**Vite+ checks** verifies formatting, lint, types and tests. **Performance
budgets** builds Kvist and runs `pnpm perf check --no-adblock` under xvfb
on Ubuntu. Ad blocking is off because the filter lists change.

The performance job uses a read-only token. A push to main saves the
verdicts as the `perf-check` artifact. For a PR, the job looks for that
artifact from the exact base commit. If none exists, the summary shows
only the PR's measurements.

Once `.github/workflows/perf-comment.yml` is on main, it posts the GitHub
check result and a table of reported measurements as a PR comment. It never
runs PR code or reposts PR-supplied Markdown. If the table cannot fit, the
comment links to the full job summary. It skips stale PR revisions. Fork
PRs get the job summary only.

### Benchmarks of pure code

`pnpm bench` runs Vitest benchmarks for `update`, `resolveKey`, omnibox
completion and `parseSettings`. They are a trend only. Nothing gates on them.
