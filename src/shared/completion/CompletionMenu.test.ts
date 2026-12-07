import { render } from "svelte/server";
import { expect, test } from "vite-plus/test";
import CompletionMenu from "./CompletionMenu.svelte";

test("active and inactive hints both expose their full text as a tooltip", () => {
  const active = "https://example.com/active/" + "a".repeat(100);
  const inactive = "https://example.com/inactive/" + "b".repeat(100);

  const { body } = render(CompletionMenu, {
    props: {
      candidates: [
        { label: "Active", value: active, hint: active },
        { label: "Inactive", value: inactive, hint: inactive },
        { label: "Without a hint", value: "no-hint" },
      ],
      index: 0,
      onaccept: () => {},
    },
  });

  const hints = [
    ...body.matchAll(/<span class="kv-completion__hint" title="([^"]*)">([^<]*)<\/span>/g),
  ];
  expect(body.match(/class="kv-completion__hint"/g)).toHaveLength(2);
  expect(hints.map(([, tooltip, text]) => [tooltip, text])).toEqual([
    [active, active],
    [inactive, inactive],
  ]);
});
