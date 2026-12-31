import { LOGO, STYLE_NAMES } from "../art/styles.js";

const ENTRANCE_KEY = "kv-newtab-entrance";
const ENTRANCE_MS = 1600;
const RELEASE_AFTER_MS = 1000;

/** Lets the next frame start while the last one is still being drawn. */
const FRAMES_IN_FLIGHT = 2;

/** The logo fills less of its box than the digits do. */
const LOGO_SCALE = 1.27;

const ease = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);
const clamp = (x, limit) => Math.max(-limit, Math.min(limit, x));
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

/** The full entrance plays in the first new tab of a day. */
function isFirstToday() {
  const today = new Date().toDateString();

  try {
    if (localStorage.getItem(ENTRANCE_KEY) === today) return false;
    localStorage.setItem(ENTRANCE_KEY, today);

    return true;
  } catch {
    return false;
  }
}

const probe = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });

/** Any CSS colour as red, green, blue and alpha from 0 to 1. */
function channels(colour) {
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = colour;
  probe.fillRect(0, 0, 1, 1);

  return [...probe.getImageData(0, 0, 1, 1).data].map((value) => value / 255);
}

function readTheme(element) {
  const style = getComputedStyle(element);
  const token = (name) => style.getPropertyValue(`--kv-newtab-${name}`).trim();
  const rgb = (name) => channels(token(name)).slice(0, 3);
  const paper = rgb("bg");
  const weight = Number(token("clock-weight")) || 600;

  return {
    style: token("art"),
    font: style.fontFamily,
    pen: 50 + Math.min(900, Math.max(100, weight)) * 0.05,
    glow: channels(token("glow"))[3] * 1.7,
    light: paper[0] * 0.3 + paper[1] * 0.6 + paper[2] * 0.1 > 0.5 ? 1 : 0,
    palette: {
      paper,
      ink: rgb("art-ink"),
      ink1: rgb("art-1"),
      ink2: rgb("art-2"),
      ink3: rgb("art-3"),
      ink4: rgb("art-4"),
    },
  };
}

/** Which figures are on show, and how far one has melted into the other. */
function createMelt(figure) {
  let from = figure;
  let to = figure;
  let progress = 1;
  let duration = 1;

  return {
    target: () => to,
    show(next) {
      from = to = next;
      progress = 1;
    },
    start(next, ms) {
      from = to;
      to = next;
      progress = reducedMotion.matches ? 1 : 0;
      duration = ms;
    },
    step(ms) {
      progress = Math.min(1, progress + ms / duration);

      return progress < 1;
    },
    figures: () => [from, to],
    amount: () => (from === to ? 1 : ease(progress)),
  };
}

/**
 * The clock beside the search field. A worker builds and draws it. The page
 * keeps the last picture, so the worker and its GPU context can go as soon as
 * the clock is still.
 */
export function initArt() {
  const slot = document.querySelector(".kv-art");
  const canvas = document.querySelector(".kv-art__canvas");
  const search = document.getElementById("start-query");
  const screen = canvas.getContext("bitmaprenderer");

  let theme = readTheme(slot);
  let time = "";
  let melt;
  let worker;
  let waiting = 0;
  let frame = 0;
  let before = 0;
  let release;
  let entrance = 1;
  let hold = 0;
  let stir = 3;
  let energy = 0;
  let attention = 0;
  let tilt = [0, 0];
  let lean = [0, 0];

  const isSearching = () => document.activeElement === search;
  const isShown = () => STYLE_NAMES.includes(theme.style) && slot.clientWidth > 0;

  function letGo() {
    clearTimeout(release);
    cancelAnimationFrame(frame);
    worker?.terminate();
    worker = undefined;
    waiting = 0;
    frame = 0;
  }

  /** Without the art, or a GPU to draw it, the page shows the time as text. */
  function showText() {
    letGo();
    document.body.classList.add("is-plain");
    document.body.classList.remove("is-entering");
  }

  function giveUp() {
    theme.style = "none";
    showText();
  }

  function startWorker() {
    const started = new Worker(new URL("../art/worker.js", import.meta.url), { type: "module" });

    started.onerror = giveUp;
    started.onmessage = ({ data }) => {
      if (started !== worker) return;
      waiting -= 1;

      if (data.bitmap) screen.transferFromImageBitmap(data.bitmap);
      else giveUp();
    };

    return started;
  }

  function draw() {
    const scale = Math.min(2, devicePixelRatio);
    const area = canvas.getBoundingClientRect();
    const place = slot.getBoundingClientRect();
    const [from, to] = melt.figures().map((figure) => (figure === LOGO ? LOGO_SCALE : 1));
    const amount = melt.amount();
    const box = Math.min(place.width * 1.06, place.height);

    waiting += 1;
    worker.postMessage({
      style: theme.style,
      font: theme.font,
      pen: theme.pen,
      figures: melt.figures(),
      next: melt.target() === LOGO ? time : undefined,
      frame: {
        width: Math.max(1, Math.round(area.width * scale)),
        height: Math.max(1, Math.round(area.height * scale)),
        scale,
        palette: theme.palette,
        numbers: {
          size: box * (from + (to - from) * amount) * scale,
          entrance: ease(entrance),
          melt: amount,
          attention,
          light: theme.light,
          glow: theme.glow,
          time: stir,
        },
        pairs: {
          centre: [
            (place.x - area.x + place.width / 2) * scale,
            (place.y - area.y + place.height / 2) * scale,
          ],
          tilt,
        },
      },
    });
  }

  function push(amount) {
    if (!reducedMotion.matches) energy = Math.max(energy, amount);
  }

  function step(now) {
    if (waiting >= FRAMES_IN_FLIGHT) {
      frame = requestAnimationFrame(step);

      return;
    }

    const ms = Math.min(33, Math.max(0, now - before));
    const seconds = ms / 1000;
    const wanted = isSearching() ? 1 : 0;

    before = now;

    if (hold > 0) hold -= ms;
    else entrance = Math.min(1, entrance + ms / ENTRANCE_MS);

    if (entrance > 0.55) document.body.classList.remove("is-entering");

    const isMelting = melt.step(ms);

    attention += (wanted - attention) * Math.min(1, seconds * 7);
    tilt = tilt.map((value, i) => value + (lean[i] - value) * Math.min(1, seconds * 5));
    energy *= Math.exp(-seconds * 1.8);
    stir += seconds * Math.min(1, energy);
    draw();

    const isLeavingLogo = entrance === 1 && !isMelting && melt.target() === LOGO && !isSearching();

    if (isLeavingLogo) {
      melt.start(time, 1300);
      push(0.7);
    }

    const isBusy =
      isLeavingLogo ||
      entrance < 1 ||
      melt.amount() < 1 ||
      energy > 0.05 ||
      Math.abs(wanted - attention) > 0.01 ||
      Math.hypot(lean[0] - tilt[0], lean[1] - tilt[1]) > 0.002;

    frame = isBusy ? requestAnimationFrame(step) : 0;

    if (!isBusy) rest();
  }

  /** Lets go once the clock has been still for a while and every frame has arrived. */
  function rest() {
    clearTimeout(release);
    release = setTimeout(() => (waiting > 0 ? rest() : letGo()), RELEASE_AFTER_MS);
  }

  function wake(amount = 0) {
    if (!melt || document.hidden) return;

    if (!isShown()) {
      showText();

      return;
    }

    push(amount);

    if (frame) return;
    clearTimeout(release);
    worker ??= startWorker();
    document.body.classList.remove("is-plain");
    before = performance.now();
    frame = requestAnimationFrame(step);
  }

  function start() {
    if (!isShown()) {
      showText();

      return;
    }

    melt = createMelt(time);

    if (reducedMotion.matches || !isFirstToday()) {
      wake();

      return;
    }

    melt.show(LOGO);
    document.body.classList.add("has-entrance", "is-entering");
    entrance = 0;
    hold = 250;
    wake(1.5);
  }

  /** Puts the current time on show, unless the logo has the stage. */
  function catchUp() {
    if (!melt) {
      start();

      return;
    }

    if (melt.target() !== LOGO && melt.target() !== time) melt.start(time, 1200);
    wake(0.7);
  }

  search.addEventListener("focus", () => {
    document.body.classList.remove("is-entering");

    if (!melt || !isShown()) return;

    if (melt.target() !== LOGO) melt.start(LOGO, 800);
    wake(0.8);
  });
  search.addEventListener("blur", () => wake(0.3));
  search.addEventListener("input", () => wake(1));

  window.addEventListener("pointermove", (event) => {
    if (reducedMotion.matches || !isShown()) return;
    const place = slot.getBoundingClientRect();
    const reach = Math.min(place.width, place.height) * 1.4;

    lean = [
      clamp((event.clientX - place.x - place.width / 2) / reach, 0.6),
      clamp((event.clientY - place.y - place.height / 2) / reach, 0.5),
    ];
    wake(0.45);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) letGo();
    else if (time) catchUp();
  });

  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    theme = readTheme(slot);
    wake();
  });

  const sizes = new ResizeObserver(() => {
    if (melt) wake();
    else if (time && isShown()) start();
  });

  sizes.observe(canvas);
  sizes.observe(slot);

  return {
    setTime(next) {
      if (next === time) return;
      time = next;

      if (!document.hidden) catchUp();
    },
  };
}
