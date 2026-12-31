import { initArt } from "./widgets/art.js";
import { initClock } from "./widgets/clock.js";
import { initLinks } from "./widgets/links.js";
import { initResume } from "./widgets/resume.js";
import { initSearch } from "./widgets/search.js";

const art = initArt();

const content = [initClock((time) => art.setTime(time)), initLinks()];

initSearch();

initResume();

// Shown at once and whole, so nothing moves as the greeting and links arrive.
await Promise.allSettled(content);

document.body.classList.remove("is-loading");
