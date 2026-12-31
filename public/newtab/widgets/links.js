/** Bare hosts ("github.com") would resolve relative to kvist://newtab. */
function href(url) {
  return /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
}

function part(name, text) {
  const element = document.createElement("span");

  element.className = `start-tile__${name}`;
  element.textContent = text;

  return element;
}

/** A tile: the link's first letter, its name and its site. */
function tile(link) {
  const a = document.createElement("a");
  const mark = part("mark", link.name.trim().charAt(0).toUpperCase());

  a.href = href(link.url);
  a.className = "start-tile";
  mark.setAttribute("aria-hidden", "true");
  a.append(mark, part("name", link.name), part("host", a.host.replace(/^www\./, "")));

  return a;
}

/** Quick links, driven by [[newtab.links]] in config.toml. */
export async function initLinks() {
  const startLinks = document.getElementById("start-links");

  let links;

  try {
    links = (await (await fetch("config.json")).json()).links;
  } catch {
    return; // no links is not worth breaking the page over
  }

  for (const link of links) {
    if (!link.name.trim()) continue;
    startLinks.appendChild(tile(link));
  }
}
