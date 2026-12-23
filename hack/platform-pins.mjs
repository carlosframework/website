// The versions the Platform page and the self-host guide name: read them,
// or move them all together. hack/bump-platform.mjs and
// hack/check-current.mjs are the two commands built on this.

const VERSION = /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const ANY_VERSION = /\bv\d+\.\d+\.\d+/g;
// v0.68.0-rc1, v0.68.0.1 or v0.068.0: not a release these pages may name.
const NOT_A_RELEASE = /\bv\d+\.\d+\.\d+(?!\d)(?:[-+]\w|\.\d|[A-Za-z_])[\w.+-]*|\bv(?:\d+\.){0,2}0\d+(?:\.\d+)*/;
// The guide tells readers of its first edition to reinstall, and names the
// release that edition used. That one never moves.
const HISTORY = /which used v\d+\.\d+\.\d+/g;
const COMMIT = /(git checkout --detach )([0-9a-f]{7,40})\b/g;
const RELEASE_LINK = /(releases\/tag\/)(v\d+\.\d+\.\d+)(")/g;
const CHECKED = /(Checked against )(v\d+\.\d+\.\d+)( · )(\d{1,2} [A-Z][a-z]+ \d{4})/g;

export const isRelease = (v) => VERSION.test(v);

function only(matches, what) {
  if (matches.length !== 1) throw new Error(`expected one ${what}, found ${matches.length}`);
  return matches[0];
}

const outsideHistory = (html) => html.replace(HISTORY, "");

export function readPins({ platformHtml, guideHtml }) {
  const odd = `${platformHtml}\n${guideHtml}`.match(NOT_A_RELEASE);
  if (odd) throw new Error(`${odd[0]} is not a vX.Y.Z release`);
  // The console and host update commands each set a version.
  for (const [what, set] of [["version=", /\bversion=([^\s<]*)/g], ["--version", /--version ([^\s<]*)/g]]) {
    const v = only([...guideHtml.matchAll(set)], `${what} in the guide's update commands`)[1];
    if (!isRelease(v)) throw new Error(`the guide's commands set version ${v}, which is not a vX.Y.Z release`);
  }
  const link = only([...platformHtml.matchAll(RELEASE_LINK)], "release link on the Platform page");
  const checked = only([...platformHtml.matchAll(CHECKED)], "“Checked against” line on the Platform page");
  if (link[2] !== checked[2]) throw new Error(`the Platform page says ${checked[2]} but links to ${link[2]}`);
  const guide = [...new Set(outsideHistory(guideHtml).match(ANY_VERSION) ?? [])];
  if (guide.length === 0) throw new Error("the self-host guide names no version");
  const template = only([...guideHtml.matchAll(COMMIT)], "template commit in the self-host guide")[2];
  return { page: checked[2], checked: checked[4], guide, template };
}

export function longDate(iso) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00Z`) : new Date(NaN);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) throw new Error(`not a YYYY-MM-DD date: ${iso}`);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}

export function movePins(pages, { version, date, template }) {
  if (!VERSION.test(version)) throw new Error(`not a vX.Y.Z release: ${version}`);
  if (!/^[0-9a-f]{40}$/.test(template)) throw new Error("the template commit must be the full 40 characters");
  const before = readPins(pages); // throws when a page no longer has the shape this expects
  // A second version on the guide may be another tool's, which must not move.
  if (before.guide.length !== 1) throw new Error(`the guide names more than one version: ${before.guide.join(", ")}`);
  const when = longDate(date);
  const kept = [];
  const moved = {
    platformHtml: pages.platformHtml
      .replace(RELEASE_LINK, `$1${version}$3`)
      .replace(CHECKED, `$1${version}$3${when}`),
    guideHtml: pages.guideHtml
      .replace(HISTORY, (m) => `\0${kept.push(m) - 1}\0`)
      .replace(ANY_VERSION, version)
      .replace(COMMIT, `$1${template}`)
      .replace(/\0(\d+)\0/g, (_, i) => kept[Number(i)]),
  };
  const now = readPins(moved);
  if (now.page !== version || now.checked !== when || now.guide.join() !== version || now.template !== template)
    throw new Error(`the pages did not move cleanly: ${JSON.stringify(now)}`);
  return moved;
}
