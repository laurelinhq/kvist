import { describe, expect, test } from "vite-plus/test";
import {
  arrange,
  completionGrow,
  DEFAULT_LAYOUT,
  isIntegrated,
  isPalette,
  elementDirection,
  paletteSize,
  showsTabStripAddress,
  tabStripHoldsAddress,
  urlFocusOpensPalette,
  type Layout,
  SUPPORT,
} from "./layout";

const moved = (changes: Partial<Layout>): Layout => ({ ...DEFAULT_LAYOUT, ...changes });

test("the default layout is today's chrome, top to bottom", () => {
  expect(arrange(DEFAULT_LAYOUT)).toEqual({
    top: ["tabs", "omnibox"],
    bottom: ["bookmarks", "downloads", "status", "find"],
    left: [],
    right: [],
    floating: [],
    integrated: [],
    overlay: ["completion"],
  });
});

test("an integrated omnibox leaves the shell, and the strip keeps its own place", () => {
  const layout = moved({
    omnibox: { ...DEFAULT_LAYOUT.omnibox, region: "integrated", order: -5 },
    find: { ...DEFAULT_LAYOUT.find, region: "top", order: 0 },
  });

  expect(arrange(layout).top).toEqual(["tabs", "find"]);
  expect(arrange(layout).integrated).toEqual(["omnibox"]);
});

test("order sorts a region, and a tie falls back to the default order", () => {
  const layout = moved({
    find: { ...DEFAULT_LAYOUT.find, region: "top", order: 0 },
    omnibox: { ...DEFAULT_LAYOUT.omnibox, order: -1 },
  });

  expect(arrange(layout).top).toEqual(["omnibox", "tabs", "find"]);
});

test("a hidden element keeps its place, so it can still show when summoned", () => {
  const layout = moved({ find: { ...DEFAULT_LAYOUT.find, visible: false } });

  expect(arrange(layout).bottom).toContain("find");
});

test("an element runs along the edge it sits on", () => {
  expect(elementDirection("left")).toBe("vertical");
  expect(elementDirection("right")).toBe("vertical");
  expect(elementDirection("top")).toBe("horizontal");
  expect(elementDirection("bottom")).toBe("horizontal");
});

test("a completion list opens away from the edge its input sits on", () => {
  const anchor = { y: 0, height: 20 };

  expect(completionGrow("top", { y: 900, height: 20 }, 1000)).toBe("down");
  expect(completionGrow("bottom", anchor, 1000)).toBe("up");
});

test("a URL field in the tab strip opens its list away from the strip's own edge", () => {
  const field = { y: 10, height: 28 };

  expect(completionGrow("top", field, 1000)).toBe("down");
  expect(completionGrow("bottom", { y: 962, height: 28 }, 1000)).toBe("up");
  expect(completionGrow("left", field, 1000)).toBe("down");
  expect(completionGrow("right", field, 1000)).toBe("down");
});

test("at the side, a completion list opens towards the larger half of the window", () => {
  expect(completionGrow("left", { y: 100, height: 20 }, 1000)).toBe("down");
  expect(completionGrow("right", { y: 800, height: 20 }, 1000)).toBe("up");
});

test("the omnibox goes on top, at the bottom, floats or joins the tabs; the others go to any edge", () => {
  for (const id of ["tabs", "bookmarks", "downloads", "status", "find"] as const) {
    expect(SUPPORT[id].regions).toEqual(["top", "bottom", "left", "right"]);
  }

  expect(SUPPORT.omnibox.regions).toEqual(["top", "bottom", "floating", "integrated"]);
  expect(SUPPORT.completion.regions).toEqual(["overlay"]);
});

test("only the tab strip can auto-hide", () => {
  const autohiding = Object.entries(SUPPORT).filter(([, support]) => support.autohide);

  expect(autohiding.map(([id]) => id)).toEqual(["tabs"]);
});

test("only a floating omnibox is the palette", () => {
  expect(isPalette(DEFAULT_LAYOUT)).toBe(false);
  expect(
    isPalette({ ...DEFAULT_LAYOUT, omnibox: { ...DEFAULT_LAYOUT.omnibox, region: "floating" } }),
  ).toBe(true);
  expect(
    isPalette({ ...DEFAULT_LAYOUT, omnibox: { ...DEFAULT_LAYOUT.omnibox, region: "integrated" } }),
  ).toBe(false);
});

test("only an integrated omnibox sits in the tab strip", () => {
  expect(isIntegrated(DEFAULT_LAYOUT)).toBe(false);
  expect(
    isIntegrated({ ...DEFAULT_LAYOUT, omnibox: { ...DEFAULT_LAYOUT.omnibox, region: "floating" } }),
  ).toBe(false);
  expect(
    isIntegrated({
      ...DEFAULT_LAYOUT,
      omnibox: { ...DEFAULT_LAYOUT.omnibox, region: "integrated" },
    }),
  ).toBe(true);
});

describe("where URL focus goes", () => {
  const omnibox = (region: Layout["omnibox"]["region"]): Layout => ({
    ...DEFAULT_LAYOUT,
    omnibox: { ...DEFAULT_LAYOUT.omnibox, region, size: "40ch" },
  });

  const withoutTabs = (layout: Layout): Layout => ({
    ...layout,
    tabs: { ...layout.tabs, visible: false },
  });

  const withoutOmnibox = (layout: Layout): Layout => ({
    ...layout,
    omnibox: { ...layout.omnibox, visible: false },
  });

  test("a floating omnibox is the palette, for URLs and commands, at its own size", () => {
    expect(urlFocusOpensPalette(omnibox("floating"))).toBe(true);
    expect(isPalette(omnibox("floating"))).toBe(true);
    expect(paletteSize(omnibox("floating"))).toBe("40ch");
  });

  test("a field in a turned-off tab strip falls back to the palette for URLs only, at normal width", () => {
    const layout = withoutTabs(omnibox("integrated"));

    expect(urlFocusOpensPalette(layout)).toBe(true);
    expect(isPalette(layout)).toBe(false);
    expect(paletteSize(layout)).toBe(undefined);
  });

  test("a field in a shown or tucked strip, or only hidden itself, keeps URL focus in the chrome", () => {
    const autohide = omnibox("integrated");

    expect(urlFocusOpensPalette(omnibox("integrated"))).toBe(false);
    expect(urlFocusOpensPalette({ ...autohide, tabs: { ...autohide.tabs, autohide: true } })).toBe(
      false,
    );
    expect(urlFocusOpensPalette(withoutOmnibox(omnibox("integrated")))).toBe(false);
  });

  test("a bar at an edge never opens the palette, with or without tabs", () => {
    expect(urlFocusOpensPalette(omnibox("top"))).toBe(false);
    expect(urlFocusOpensPalette(withoutTabs(omnibox("bottom")))).toBe(false);
    expect(paletteSize(omnibox("top"))).toBe(undefined);
  });
});

describe("the address in the tab strip", () => {
  const withOmnibox = (region: Layout["omnibox"]["region"], addressInTabs: boolean): Layout => ({
    ...DEFAULT_LAYOUT,
    omnibox: { ...DEFAULT_LAYOUT.omnibox, region, addressInTabs },
  });

  test("shows only when asked for and the omnibox floats", () => {
    expect(showsTabStripAddress(DEFAULT_LAYOUT)).toBe(false);
    expect(showsTabStripAddress(withOmnibox("floating", false))).toBe(false);
    expect(showsTabStripAddress(withOmnibox("floating", true))).toBe(true);
    expect(showsTabStripAddress(withOmnibox("top", true))).toBe(false);
    expect(showsTabStripAddress(withOmnibox("integrated", true))).toBe(false);
  });

  test("is held on screen only by a strip that is neither hidden nor auto-hidden", () => {
    const layout = withOmnibox("floating", true);

    expect(tabStripHoldsAddress(layout)).toBe(true);
    expect(tabStripHoldsAddress({ ...layout, tabs: { ...layout.tabs, visible: false } })).toBe(
      false,
    );
    expect(tabStripHoldsAddress({ ...layout, tabs: { ...layout.tabs, autohide: true } })).toBe(
      false,
    );
    expect(tabStripHoldsAddress({ ...layout, tabs: { ...layout.tabs, region: "left" } })).toBe(
      true,
    );
  });

  test("leaves URL focus and the palette's size as the floating omnibox has them", () => {
    const layout = withOmnibox("floating", true);

    expect(urlFocusOpensPalette(layout)).toBe(true);
    expect(isPalette(layout)).toBe(true);
    expect(paletteSize({ ...layout, omnibox: { ...layout.omnibox, size: "80ch" } })).toBe("80ch");
  });
});
