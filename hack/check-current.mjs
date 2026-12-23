// Are the live platform pages on the latest CARLOS release?
//
//   node hack/check-current.mjs [--grace-hours 48]
//
// Exit 0: current, or behind for less than the grace period. 1: behind.
// 2: could not tell. It reads public pages only, and changes nothing.
//
// The release recipe ends with this, with no grace. A daily job runs it with
// 48 hours, so it speaks up only when a release has skipped a step.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { readPins } from "./platform-pins.mjs";

const HOUR = 3600_000;
const TEMPLATE_REPO = "https://amadan.net/carlos/opentofu";
const parts = (v) => v.slice(1).split(".").map(Number);
export function older(a, b) {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
}

const newestOf = (releases) => releases.reduce((a, r) => (a && !older(a.tag, r.tag) ? a : r), null);

// releases: [{tag, publishedAt}]. templatePins: {host, console, onMain}, read
// at the commit the guide names.
export function judge({ releases, now, graceHours, pins, changelogTop, templatePins }) {
  const newest = newestOf(releases);
  if (!newest) throw new Error("no releases to compare with");
  const latest = newest.tag;
  const problems = [];
  // What each page names. The oldest one decides how long it has been behind.
  const named = [
    ["the Platform page", pins.page],
    ...pins.guide.map((v) => ["the self-host guide", v]),
    ["the changelog", changelogTop],
    ["the template's hosts", templatePins.host],
    ["the template's console", templatePins.console],
  ];
  for (const [what, v] of named) if (v !== latest) problems.push(`${what}: ${v}, latest is ${latest}`);
  const wrong = named
    .filter(([, v]) => /^v\d+\.\d+\.\d+$/.test(v) && older(latest, v))
    .map(([what, v]) => `${what} names ${v}, which isn't released`);
  if (!templatePins.onMain) wrong.push(`the guide's template commit ${pins.template} is not on the template's main branch`);
  else if (![templatePins.host, templatePins.console].every((v) => /^v\d+\.\d+\.\d+$/.test(v)))
    wrong.push("the template at the guide's commit doesn't pin a release for both the hosts and the console");
  else if (templatePins.host !== templatePins.console) wrong.push("the template pins different releases for the hosts and the console");
  if (problems.length === 0 && wrong.length === 0) return { state: "current", problems };
  // Something inconsistent is wrong whatever its age.
  if (wrong.length > 0) return { state: "behind", problems: [...problems, ...wrong] };
  // Measured from the first release a page missed: with a release a day, the
  // newest one is always recent.
  const oldest = named.map(([, v]) => v).reduce((a, b) => (older(b, a) ? b : a));
  const missed = releases.filter((r) => older(oldest, r.tag)).map((r) => Date.parse(r.publishedAt));
  const hours = missed.length === 0 ? Infinity : (now - Math.min(...missed)) / HOUR;
  return { state: hours <= graceHours ? "waiting" : "behind", problems };
}

async function read(url, type = "text") {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { "user-agent": "carlos-website-check" } });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res[type]();
}

function templateAt(commit) {
  const dir = mkdtempSync(join(tmpdir(), "carlos-template-"));
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 });
  try {
    execFileSync("git", ["clone", "-q", "--bare", "--single-branch", "--branch", "main", TEMPLATE_REPO, dir], { stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 });
    let full;
    try {
      full = git("rev-parse", "--verify", "-q", `${commit}^{commit}`).trim();
      git("merge-base", "--is-ancestor", full, "main");
    } catch {
      return { host: "unknown", console: "unknown", onMain: false };
    }
    const script = git("show", `${full}:modules/region/cloud-init.sh.tftpl`);
    const pin = (asset) => script.match(new RegExp(`releases/download/(v\\d+\\.\\d+\\.\\d+)/${asset}"`))?.[1] ?? "none";
    return { host: pin("carlos-linux-arm64"), console: pin("carlos-console-linux-arm64"), onMain: true };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function gather({ get = read, template = templateAt } = {}) {
  const site = "https://carlosframework.com/platform/";
  const [list, platformHtml, guideHtml, changelog] = await Promise.all([
    get("https://api.github.com/repos/carlosframework/releases/releases?per_page=100", "json"),
    get(site),
    get(`${site}self-host/`),
    get(`${site}changelog/`),
  ]);
  const releases = list
    .filter((r) => !r.draft && !r.prerelease && /^v\d+\.\d+\.\d+$/.test(r.tag_name))
    .map((r) => ({ tag: r.tag_name, publishedAt: r.published_at }));
  const pins = readPins({ platformHtml, guideHtml });
  const changelogTop = changelog.match(/<h[23][^>]*>\s*(?:<[^>]+>\s*)*(v\d+\.\d+\.\d+)/)?.[1];
  if (!changelogTop) throw new Error("the changelog page names no release");
  return { releases, pins, changelogTop, templatePins: template(pins.template) };
}

export async function main({ graceHours, now = Date.now(), log = console.log, ...sources }) {
  let facts;
  try {
    facts = await gather(sources);
  } catch (e) {
    log(`could not tell: ${e.message}`);
    return 2;
  }
  const { state, problems } = judge({ ...facts, now, graceHours });
  log(`${state}: ${newestOf(facts.releases).tag} is the latest release`);
  for (const p of problems) log(`  ${p}`);
  return state === "behind" ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { values } = parseArgs({ options: { "grace-hours": { type: "string", default: "0" } } });
  const graceHours = Number(values["grace-hours"]);
  if (!(graceHours >= 0)) {
    console.error("usage: node hack/check-current.mjs [--grace-hours N]");
    process.exit(2);
  }
  process.exit(await main({ graceHours }));
}
