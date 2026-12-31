import { initArt } from "./widgets/art.js";
import { initClock } from "./widgets/clock.js";
import { initLinks } from "./widgets/links.js";
import { initResume } from "./widgets/resume.js";
import { initSearch } from "./widgets/search.js";

const art = initArt();

initClock((time) => art.setTime(time));

const links = initLinks();

initSearch();

initResume();

// Shown at once and whole, so nothing moves as the links arrive.
await Promise.allSettled([links]);

document.body.classList.remove("is-loading");
