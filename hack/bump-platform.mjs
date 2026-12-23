// Moves every CARLOS version the Platform page and the self-host guide name.
//
//   node hack/bump-platform.mjs vX.Y.Z --template <full commit> [--date YYYY-MM-DD]
//
// --template is the commit on carlos/opentofu main that pins vX.Y.Z. A
// version move alone needs no copy review; any other wording does. Read the
// release notes against the Platform page's feature list first: the page
// says it was checked against this release.
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { movePins, readPins } from "./platform-pins.mjs";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { template: { type: "string" }, date: { type: "string" } },
});
if (positionals.length !== 1 || !values.template) {
  console.error("usage: node hack/bump-platform.mjs vX.Y.Z --template <full commit> [--date YYYY-MM-DD]");
  process.exit(2);
}
const root = new URL("../", import.meta.url);
const files = { platformHtml: "src/platform/index.html", guideHtml: "src/platform/self-host/index.html" };
const pages = Object.fromEntries(Object.entries(files).map(([k, f]) => [k, readFileSync(new URL(f, root), "utf8")]));
const moved = movePins(pages, {
  version: positionals[0],
  template: values.template,
  date: values.date ?? new Date().toISOString().slice(0, 10),
});
for (const [k, f] of Object.entries(files)) writeFileSync(new URL(f, root), moved[k]);
console.log(JSON.stringify(readPins(moved)));
