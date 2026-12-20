import { test } from "vite-plus/test";
import { parseSettings } from "./settings";

const SOURCE = `
search = "https://duckduckgo.com/?q={q}"

[input]
mode = "vim"

[layout.omnibox]
region = "floating"
`;

test("config.toml", async ({ bench }) => {
  await bench.compare(
    bench("parseSettings reads a small file", () => {
      parseSettings(SOURCE);
    }),
    bench("parseSettings reads an empty file", () => {
      parseSettings("");
    }),
  );
});
