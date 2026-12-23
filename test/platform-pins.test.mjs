import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { movePins, readPins } from "../hack/platform-pins.mjs";

const src = (f) => readFileSync(new URL(`../src/platform/${f}`, import.meta.url), "utf8");
const live = { platformHtml: src("index.html"), guideHtml: src("self-host/index.html") };
const sha = "0123456789abcdef0123456789abcdef01234567";
const to = { version: "v0.99.0", date: "2026-12-24", template: sha };
const pages = {
  platformHtml: '<a href="https://github.com/carlosframework/releases/releases/tag/v0.68.0">Checked against v0.68.0 · 23 December 2026</a>',
  guideHtml: "<p>Installs CARLOS v0.68.0. An earlier version of this guide, which used v0.28.15, needs a reinstall.</p><code>git checkout --detach abcdef0\nversion=v0.68.0\ncarlos system update --version v0.68.0\n</code><p>ok v0.68.0</p>",
};

test("moves every pin", () => {
  assert.deepEqual(readPins(movePins(pages, to)), { page: "v0.99.0", checked: "24 December 2026", guide: ["v0.99.0"], template: sha });
});

test("moves the real pages, and changes nothing but the pins", () => {
  const moved = movePins(live, to);
  assert.deepEqual(readPins(moved), { page: "v0.99.0", checked: "24 December 2026", guide: ["v0.99.0"], template: sha });
  const mask = (s) => s.replace(/v\d+\.\d+\.\d+/g, "V").replace(/--detach [0-9a-f]+/g, "C").replace(/· \d+ \w+ \d{4}/g, "D");
  assert.equal(mask(moved.platformHtml), mask(live.platformHtml));
  assert.equal(mask(moved.guideHtml), mask(live.guideHtml));
});

test("leaves the v0.28.15 reinstall note alone", () => {
  assert.match(movePins(pages, to).guideHtml, /which used v0\.28\.15, needs/);
});

test("moving twice is the same as moving once", () => {
  assert.deepEqual(movePins(movePins(pages, to), to), movePins(pages, to));
});

test("a page without its checked line throws", () => {
  assert.throws(() => movePins({ ...pages, platformHtml: pages.platformHtml.replace("Checked against", "Checked") }, to), /Checked against/);
});

test("a guide without its template commit throws", () => {
  assert.throws(() => movePins({ ...pages, guideHtml: pages.guideHtml.replace("--detach", "") }, to), /template commit/);
});

for (const [what, bad] of [
  ["a version not shaped vX.Y.Z", { version: "0.99.0" }],
  ["a short template commit", { template: "abcdef0" }],
  ["a date that does not exist", { date: "2026-02-30" }],
]) test(`refuses ${what}`, () => assert.throws(() => movePins(pages, { ...to, ...bad })));

test("a release candidate is not a release", () => {
  const guideHtml = pages.guideHtml.replace("version=v0.68.0", "version=v0.68.0-rc1");
  assert.throws(() => readPins({ ...pages, guideHtml }), /v0\.68\.0-rc1 is not/);
});

test("a command's version without its v, or with a leading zero, is not a release", () => {
  for (const bad of ["0.67.0", "v0.068.0", "v0.68.00", "latest"]) {
    const guideHtml = pages.guideHtml.replace("version=v0.68.0", `version=${bad}`);
    assert.throws(() => readPins({ ...pages, guideHtml }), /not a vX\.Y\.Z release/, bad);
  }
});

test("a guide missing either update version throws", () => {
  for (const gone of ["version=v0.68.0", "--version v0.68.0"]) {
    const guideHtml = live.guideHtml.replace(new RegExp(gone.replace(/v0.*/, "v[\\d.]+")), "");
    assert.notEqual(guideHtml, live.guideHtml);
    assert.throws(() => readPins({ ...live, guideHtml }), /in the guide's update commands/, gone);
  }
});

test("refuses to move a guide that names another version too", () => {
  const guideHtml = `${pages.guideHtml}<p>Needs OpenTofu v1.11.0.</p>`;
  assert.throws(() => movePins({ ...pages, guideHtml }, to), /more than one version: v0\.68\.0, v1\.11\.0/);
});
