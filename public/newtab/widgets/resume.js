function recentLink(page) {
  const link = document.createElement("a");
  const title = document.createElement("span");
  const host = document.createElement("span");

  link.className = "kv-resume__link";
  link.href = page.url;
  title.className = "kv-resume__title";
  title.dir = "auto";
  title.textContent = page.title;
  host.className = "kv-resume__host";
  host.textContent = page.host;
  link.append(title, host);

  return link;
}

export function initResume() {
  const section = document.querySelector(".kv-resume");
  const list = section.querySelector(".kv-resume__pages");
  let pending;

  function clear() {
    pending?.abort();
    pending = undefined;
    list.replaceChildren();
  }

  window.addEventListener("pagehide", () => {
    section.open = false;
    clear();
  });

  section.addEventListener("toggle", async () => {
    clear();

    if (!section.open) return;

    pending = new AbortController();
    const { signal } = pending;
    list.textContent = "Loading recent pages…";

    try {
      const response = await fetch("recent", { signal });

      if (!response.ok) throw new Error("Recent pages unavailable");
      const pages = await response.json();

      if (signal.aborted || !section.open) return;

      if (pages.length === 0) list.textContent = "No recent pages";
      else list.replaceChildren(...pages.map(recentLink));
    } catch {
      if (!signal.aborted && section.open)
        list.textContent = "Couldn’t load recent pages. Close and reopen to retry.";
    }
  });
}
