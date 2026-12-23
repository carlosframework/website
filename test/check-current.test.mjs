import assert from "node:assert/strict";
import { test } from "node:test";
import { judge, main } from "../hack/check-current.mjs";

const now = Date.parse("2026-12-24T12:00:00Z");
const ago = (h) => new Date(now - h * 3600_000).toISOString();
const facts = (over = {}) => ({
  releases: [{ tag: "v0.68.0", publishedAt: ago(5) }, { tag: "v0.67.0", publishedAt: ago(30) }],
  now, graceHours: 0,
  pins: { page: "v0.68.0", checked: "23 December 2026", guide: ["v0.68.0"], template: "abc1234" },
  changelogTop: "v0.68.0",
  templatePins: { host: "v0.68.0", console: "v0.68.0", onMain: true },
  ...over,
});
const behindGuide = { pins: { ...facts().pins, guide: ["v0.67.0"] } };

test("all on the latest is current", () => {
  assert.deepEqual(judge(facts()), { state: "current", problems: [] });
});
test("a guide one release behind is behind, and names the page and both versions", () => {
  const { state, problems } = judge(facts(behindGuide));
  assert.equal(state, "behind");
  assert.deepEqual(problems, ["the self-host guide: v0.67.0, latest is v0.68.0"]);
});
test("behind within 48 hours is waiting", () => {
  assert.equal(judge(facts({ ...behindGuide, graceHours: 48 })).state, "waiting");
});
test("behind after 48 hours is behind", () => {
  const releases = [{ tag: "v0.68.0", publishedAt: ago(49) }, { tag: "v0.67.0", publishedAt: ago(80) }];
  assert.equal(judge(facts({ ...behindGuide, releases, graceHours: 48 })).state, "behind");
});
test("a new release every day does not reset the clock", () => {
  const releases = [{ tag: "v0.63.0", publishedAt: ago(1) }, { tag: "v0.62.0", publishedAt: ago(30) }, { tag: "v0.61.0", publishedAt: ago(72) }, { tag: "v0.60.0", publishedAt: ago(90) }];
  const all = "v0.60.0";
  assert.equal(judge(facts({ releases, graceHours: 48, changelogTop: all, pins: { ...facts().pins, page: all, guide: [all] }, templatePins: { host: all, console: all, onMain: true } })).state, "behind");
});
test("the latest is the highest version, not the last one published", () => {
  const releases = [{ tag: "v0.67.1", publishedAt: ago(1) }, { tag: "v0.68.0", publishedAt: ago(9) }];
  assert.equal(judge(facts({ releases })).state, "current");
});
for (const [what, templatePins] of [
  ["different host and console pins", { host: "v0.68.0", console: "v0.67.0", onMain: true }],
  ["a template commit not on main", { host: "unknown", console: "unknown", onMain: false }],
  ["a template with no console pin", { host: "v0.68.0", console: "none", onMain: true }],
]) test(`${what}: behind, whatever the grace`, () => assert.equal(judge(facts({ templatePins, graceHours: 1000 })).state, "behind"));
test("a page naming an unpublished release is behind", () => {
  assert.equal(judge(facts({ changelogTop: "v0.69.0", graceHours: 48 })).state, "behind");
});
test("an unpublished release on one page isn't excused by another being recently behind", () => {
  assert.equal(judge(facts({ ...behindGuide, changelogTop: "v0.69.0", graceHours: 48 })).state, "behind");
});

test("a version that equals the latest only as a number is behind", () => {
  assert.equal(judge(facts({ changelogTop: "v0.068.0", graceHours: 48 })).state, "behind");
});

test("a malformed changelog version is behind, even while another page waits", () => {
  for (const changelogTop of ["v0.68.0-rc1", "v0.068.0"])
    assert.equal(judge(facts({ ...behindGuide, changelogTop, graceHours: 48 })).state, "behind", changelogTop);
});

test("a failed fetch exits 2 and never says current", async () => {
  const lines = [];
  const code = await main({ graceHours: 48, log: (l) => lines.push(l), get: async () => { throw new Error("offline"); } });
  assert.equal(code, 2);
  assert.deepEqual(lines, ["could not tell: offline"]);
});
test("reads the pages end to end", async () => {
  const get = async (url) => {
    if (url.includes("api.github.com")) return [{ tag_name: "v0.68.0", published_at: ago(5), draft: false, prerelease: false }];
    if (url.endsWith("/changelog/")) return '<h2><a href="#v0-68-0">v0.68.0</a></h2>';
    if (url.endsWith("/self-host/")) return "git checkout --detach abcdef0 version=v0.68.0 --version v0.68.0 ";
    return 'releases/tag/v0.68.0" Checked against v0.68.0 · 23 December 2026';
  };
  const code = await main({ graceHours: 0, now, log: () => {}, get, template: () => ({ host: "v0.68.0", console: "v0.68.0", onMain: true }) });
  assert.equal(code, 0);
});
