const ui = {
  error: document.getElementById("error"),
  state: document.getElementById("save-state"),
  mode: document.getElementById("input-mode"),
  search: document.getElementById("search-fields"),
  setup: document.getElementById("setup-fields"),
  map: document.getElementById("layout-map"),
  layout: document.getElementById("layout-fields"),
  tokens: document.getElementById("token-fields"),
  keyFilter: document.getElementById("key-filter"),
  keys: document.getElementById("key-fields"),
  filter: document.getElementById("token-filter"),
  save: document.getElementById("save"),
  revert: document.getElementById("revert"),
  toast: document.getElementById("toast"),
};

const TOAST_MS = 2500;

let snapshot;
let draft;
let savedDraft;
let toastTimer;
let previewTimer;
let latestPreview = 0;
let styleRevision = 0;
const views = document.querySelectorAll(".kv-settings__bar nav button");

for (const view of views) {
  view.addEventListener("click", () => {
    for (const button of views) {
      button.setAttribute("aria-pressed", String(button === view));
      document.getElementById(button.getAttribute("aria-controls")).hidden = button !== view;
    }

    window.scrollTo(0, 0);
  });
}

const setupTouched = new Set();

const by = (tag, className, text) => {
  const node = document.createElement(tag);

  if (className) node.className = className;

  if (text !== undefined) node.textContent = text;

  return node;
};

async function request(path, body) {
  const options = {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin",
  };

  if (body !== undefined) {
    options.headers = { "content-type": "application/json" };
    options.body = JSON.stringify(body);
  }

  const response = await fetch(path, options);

  const data = await response.json();

  if (!response.ok) throw new Error(data.error ?? response.statusText);

  return data;
}

function setError(error) {
  ui.error.textContent = error instanceof Error ? error.message : "";
}

function setState(text, warning = false) {
  ui.state.textContent = text;
  ui.state.classList.toggle("is-warning", warning);
}

// Every draft field exists from the start, so key order matches the saved copy.
const isDirty = (value) => JSON.stringify(value) !== savedDraft;

function updateButtons(locked) {
  const dirty = isDirty(draft);
  ui.save.disabled = locked || !dirty || snapshot.revision !== latestPreview;
  ui.revert.disabled = locked || !(dirty || isDirty(snapshot.draft));
}

function showDirty() {
  updateButtons(false);
  const dirty = !ui.revert.disabled;
  setState(dirty ? "Unsaved changes" : "", dirty);
}

function toast(message) {
  clearTimeout(toastTimer);
  ui.toast.textContent = message;
  ui.toast.classList.add("is-visible");
  toastTimer = setTimeout(() => ui.toast.classList.remove("is-visible"), TOAST_MS);
}

function field(label, control) {
  const wrapper = by("label", "kv-settings__field");

  wrapper.append(by("span", "", label), control);

  return wrapper;
}

function select(values, value, onChange) {
  const control = by("select");

  for (const item of values) {
    const option = by("option", "", item.label ?? item);
    option.value = item.value ?? item;
    option.selected = option.value === value;
    control.append(option);
  }

  control.addEventListener("change", () => onChange(control.value));

  return control;
}

function checkbox(value, onChange) {
  const control = by("input");
  control.type = "checkbox";
  control.checked = value;
  control.addEventListener("change", () => onChange(control.checked));

  return control;
}

function input(value, onChange, type = "text") {
  const control = by("input");
  control.type = type;
  control.value = value ?? "";
  control.addEventListener("input", () =>
    onChange(type === "number" ? Number(control.value) : control.value),
  );

  return control;
}

const RECIPE_OWN = "";

// Clearing the override lets the next recipe change pick the colour again.
function colourSelect(key, values) {
  const options = [{ value: RECIPE_OWN, label: "The recipe's own" }, ...values];

  return select(options, draft.setup[key] ?? RECIPE_OWN, (value) => {
    if (value === RECIPE_OWN) {
      setupTouched.delete(key);
      // Undefined, not deleted: the key keeps its place, so isDirty's JSON compare stays fair.
      draft.setup[key] = undefined;
    } else {
      setupTouched.add(key);
      draft.setup[key] = value;
    }
  });
}

function renderSetup() {
  ui.setup.replaceChildren();

  const recipe = select(
    snapshot.options.recipes.map((item) => ({ value: item.id, label: item.name })),
    draft.setup.recipe,
    (value) => {
      draft.setup.recipe = value;
      const chosen = snapshot.options.recipes.find((item) => item.id === value);

      if (chosen === undefined) return;

      if (!setupTouched.has("inputMode")) draft.setup.inputMode = chosen.inputMode;

      if (!setupTouched.has("colorscheme")) draft.setup.colorscheme = chosen.colorscheme;

      if (!setupTouched.has("appearance")) draft.setup.appearance = chosen.appearance;

      if (!setupTouched.has("omnibox")) {
        draft.setup.omnibox = chosen.omnibox;
        draft.layout.omnibox.region = chosen.omnibox;
      }

      if (!setupTouched.has("tabs")) {
        draft.setup.tabs = chosen.tabs;
        draft.layout.tabs.region = chosen.tabs;
      }

      renderSetup();
      renderLayout();
      ui.setup.querySelector("select").focus();
    },
  );

  const colorscheme = colourSelect("colorscheme", snapshot.options.colorschemes);

  const appearance = colourSelect("appearance", [
    { value: "system", label: "System" },
    { value: "dark", label: "Dark" },
    { value: "light", label: "Light" },
  ]);

  const inputMode = select(["vim", "standard"], draft.setup.inputMode, (value) => {
    setupTouched.add("inputMode");
    draft.setup.inputMode = value;
  });

  const density = select(
    ["compact", "normal", "comfortable"],
    draft.setup.density,
    (value) => (draft.setup.density = value),
  );

  const search = input(draft.setup.searchUrl, (value) => {
    draft.setup.searchUrl = value;
    updateExample();
  });

  search.setAttribute("aria-describedby", "search-hint");
  search.spellcheck = false;
  updateExample();

  for (const node of [recipe, colorscheme, appearance, inputMode, density])
    node.addEventListener("change", queuePreview);
  search.addEventListener("input", queuePreview);

  ui.setup.append(
    field("Recipe", recipe),
    field("Colorscheme", colorscheme),
    field("Appearance", appearance),
    field("Density", density),
  );
  ui.mode.replaceChildren(field("Input mode", inputMode));
  ui.search.replaceChildren(field("Search URL", search));
}

function updateExample() {
  const template = draft.setup.searchUrl;
  document.getElementById("search-example").textContent = template.includes("{q}")
    ? template.replace("{q}", encodeURIComponent("silver birch"))
    : "Add {q} to see the example.";
}

const partNames = {
  tabs: "Tabs",
  omnibox: "URL bar",
  bookmarks: "Bookmarks",
  downloads: "Downloads",
  status: "Status",
  find: "Find",
  completion: "Completions",
};

let selectedPart = "tabs";

function partButton(id, detail) {
  const button = by("button", "kv-settings__part", partNames[id]);
  button.type = "button";
  button.dataset.part = id;
  button.setAttribute("aria-pressed", String(selectedPart === id));

  if (detail) button.append(by("small", "", detail));

  if (!draft.layout[id].visible) button.append(by("small", "", "Hidden"));
  button.addEventListener("click", () => {
    selectedPart = id;
    renderLayout();
    ui.map.querySelector('[aria-pressed="true"]').focus();
  });

  return button;
}

function renderMap() {
  const frame = by("div", "kv-settings__frame");
  const middle = by("div", "kv-settings__middle");
  const page = by("div", "kv-settings__page", "Page");
  const extras = by("div", "kv-settings__extras");
  const { layout } = draft;

  const placed = [];

  for (const { id } of snapshot.layoutOptions) {
    const { region } = layout[id];
    const overPage = region === "floating" || region === "overlay";
    const onDemand = id === "bookmarks" || id === "downloads" || id === "find";

    if (selectedPart !== id && (overPage || onDemand)) extras.append(partButton(id, region));
    else if (overPage) page.replaceChildren(partButton(id, region));
    else placed.push(id);
  }

  const edge = (region) => {
    const strip = by("div", "kv-settings__strip");

    const parts = placed
      .filter((id) => layout[id].region === region)
      .sort((a, b) => layout[a].order - layout[b].order);

    for (const id of parts) {
      if (id === "tabs" && layout.omnibox.region === "integrated") {
        const tabs = by("div", "kv-settings__integrated");
        tabs.append(partButton("omnibox"), partButton(id));
        strip.append(tabs);
      } else {
        strip.append(partButton(id));
      }
    }

    return strip;
  };

  middle.append(edge("top"), page, edge("bottom"));
  frame.append(edge("left"), middle, edge("right"));
  ui.map.replaceChildren(frame, extras);
}

function renderLayout() {
  renderMap();
  const option = snapshot.layoutOptions.find(({ id }) => id === selectedPart);
  const { id } = option;
  const placement = draft.layout[id];
  const title = by("h3", "", partNames[id]);
  title.id = "part-title";

  const choices = option.regions.map((value) => ({
    value,
    label: value[0].toUpperCase() + value.slice(1),
  }));

  const region = select(choices, placement.region, (value) => {
    placement.region = value;

    if (id === "omnibox" || id === "tabs") {
      setupTouched.add(id);
      draft.setup[id] = value;
    }
  });

  region.disabled = choices.length === 1;
  const order = input(placement.order, (value) => (placement.order = value), "number");
  const size = input(placement.size, (value) => (placement.size = value || null));
  size.placeholder = "Auto";
  const dimensions = by("div", "kv-settings__dimensions");
  dimensions.append(field("Order", order), field("Size", size));
  const visible = checkbox(placement.visible, (value) => (placement.visible = value));
  ui.layout.replaceChildren(
    title,
    field("Position", region),
    dimensions,
    field("Visible", visible),
  );

  if (option.autohide) {
    const auto = checkbox(placement.autohide, (value) => (placement.autohide = value));
    ui.layout.append(field("Auto-hide", auto));
  }

  if (id === "omnibox") {
    const address = checkbox(placement.addressInTabs, (value) => (placement.addressInTabs = value));
    const hint = by("p", "kv-settings__hint", "Applies when the URL bar is floating.");
    hint.id = "address-in-tabs-hint";
    address.id = "address-in-tabs";
    address.setAttribute("aria-describedby", hint.id);
    ui.layout.append(field("Show address in tab strip", address), hint);
  }

  order.addEventListener("input", updatePlacement);
  size.addEventListener("input", queuePreview);
}

function updatePlacement() {
  renderMap();
  queuePreview();
}

ui.layout.addEventListener("change", (event) => {
  if (event.target.matches("select, input[type=checkbox]")) updatePlacement();
});

function renderTokens() {
  const groups = Object.groupBy(draft.tokenOverrides, (token) => token.group);

  const expanded = new Map(
    Array.from(ui.tokens.children, (group) => [
      group.dataset.name,
      group.dataset.expanded === undefined ? group.open : group.dataset.expanded === "true",
    ]),
  );

  ui.tokens.replaceChildren();

  for (const [name, tokens] of Object.entries(groups)) {
    const group = by("details", "kv-settings__group");
    const title = name[0].toUpperCase() + name.slice(1);
    group.append(by("summary", "", title));
    group.dataset.name = name;
    group.open = expanded.get(name) ?? name === "palette";

    for (const token of tokens) {
      const control = input(token.override, (value) => (token.override = value));
      control.placeholder = "Override";
      control.addEventListener("input", queuePreview);
      const row = by("label", "kv-settings__token");
      const label = by("span", "", token.name);
      label.append(by("code", "kv-settings__effective"));
      row.dataset.name = token.name;
      row.append(label, control);
      group.append(row);
    }

    ui.tokens.append(group);
  }

  refreshEffectiveTokens();
  filterTokens();
}

function filterTokens() {
  const query = ui.filter.value.trim().toLowerCase();

  for (const group of ui.tokens.children) {
    if (query) {
      group.dataset.expanded ??= String(group.open);
      group.open = true;
    } else if (group.dataset.expanded !== undefined) {
      group.open = group.dataset.expanded === "true";
      delete group.dataset.expanded;
    }

    for (const row of group.querySelectorAll("label"))
      row.hidden = !row.dataset.name.includes(query);
    group.hidden = !group.querySelector("label:not([hidden])");
  }

  document.getElementById("token-empty").hidden =
    !!ui.tokens.querySelector("details:not([hidden])");
}

function renderKeys() {
  const commands = document.createDocumentFragment();
  const bound = new Set();

  for (const action of snapshot.actions) {
    const row = by("li", "kv-settings__command");
    const label = by("div");
    label.append(
      by("strong", "", action.description),
      by("code", "kv-settings__hint", action.command),
    );
    const keys = by("div", "kv-settings__keys");

    for (const binding of action.bindings) {
      bound.add(binding.table + ":" + binding.notation);
      const key = by("div", "kv-settings__binding");
      key.append(
        by("kbd", "", binding.notation),
        by("span", "kv-settings__hint", binding.table + " · " + binding.source),
      );
      keys.append(key);
    }

    if (!action.bindings.length)
      keys.append(by("span", "kv-settings__hint", action.bindable ? "Unbound" : "Command only"));

    row.append(label, keys);

    for (const conflict of action.conflicts) row.append(conflictNote(conflict));
    commands.append(row);
  }

  for (const conflict of snapshot.conflicts) {
    if (bound.has(conflict.table + ":" + conflict.notation)) continue;
    const row = by("li", "kv-settings__command");
    row.append(conflictNote(conflict));
    commands.append(row);
  }

  ui.keys.replaceChildren(commands);
  filterKeys();
}

function conflictNote(conflict) {
  const file = conflict.file ? " (" + conflict.file + ")" : "";

  return by(
    "p",
    "kv-settings__conflict",
    `Conflict in ${conflict.table}${file}: ${conflict.notation} — ${conflict.reason}`,
  );
}

function filterKeys() {
  const query = ui.keyFilter.value.trim().toLowerCase();

  for (const row of ui.keys.children) row.hidden = !row.textContent.toLowerCase().includes(query);
  document.getElementById("key-empty").hidden = !!ui.keys.querySelector("li:not([hidden])");
}

ui.keyFilter.addEventListener("input", filterKeys);

function render(next) {
  snapshot = next;
  draft = structuredClone(snapshot.draft);
  savedDraft = JSON.stringify(snapshot.draft);
  setupTouched.clear();
  latestPreview = snapshot.revision;
  renderSetup();
  renderLayout();
  renderTokens();
  renderKeys();
  showDirty();
  setError();
}

function refreshEffectiveTokens() {
  const style = getComputedStyle(document.documentElement);

  for (const value of ui.tokens.querySelectorAll("code")) {
    value.textContent = style.getPropertyValue(value.closest("label").dataset.name).trim();
  }
}

async function preview() {
  clearTimeout(previewTimer);
  const revision = latestPreview;

  try {
    const next = await request("/preview", { revision, draft });

    if (revision < latestPreview) return;
    snapshot = next;
    showDirty();
    renderKeys();
    refreshStyle(revision);
    setError();
  } catch (error) {
    if (revision !== latestPreview) return;
    setError(error);
    setState("Preview failed", true);
  }
}

function queuePreview() {
  clearTimeout(previewTimer);
  latestPreview++;
  showDirty();
  previewTimer = setTimeout(preview, 80);
}

function refreshStyle(revision) {
  const link = document.querySelector('link[rel="stylesheet"]');
  link.href = `style.css?preview=${revision}-${++styleRevision}`;
  link.addEventListener("load", refreshEffectiveTokens, { once: true });
}

function lockEditing(locked) {
  document.querySelector(".kv-settings").inert = locked;
  updateButtons(locked);
}

async function save() {
  clearTimeout(previewTimer);
  setState("Saving… Keep Settings open until it finishes.");
  lockEditing(true);

  try {
    const next = await request("/save", { revision: latestPreview, draft });
    render(next);
    toast("Settings saved");
  } catch (error) {
    setError(error);
    setState("Save failed", true);
  } finally {
    lockEditing(false);
  }
}

async function revert() {
  clearTimeout(previewTimer);
  lockEditing(true);
  latestPreview++;

  try {
    const next = await request("/revert", { revision: latestPreview });
    render(next);
    refreshStyle(next.revision);
    toast("Changes reverted");
  } catch (error) {
    setError(error);
    queuePreview();
  } finally {
    lockEditing(false);
  }
}

ui.filter.addEventListener("input", filterTokens);

ui.save.addEventListener("click", save);

ui.revert.addEventListener("click", revert);

try {
  render(await request("/state", {}));
} catch (error) {
  setError(error);
  setState("Could not load", true);
}
