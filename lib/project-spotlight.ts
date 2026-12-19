import type { SourceId, Topic } from "./briefing";
import type { AnalysisWindow } from "./analysis";
import type { PublishedDiscussionSummary } from "./discussion-summary";
import type { TelegramDailySummary } from "./today-content";
import type { TopicDay } from "./discussion-notes";

// One name per project, followed by known handles, spellings and translations.
// Omit ambiguous terms such as "Fiber", "CKB", "Spark" and "Held".
const projects = [
  ["Bitcoin Light", "BitcoinLightApp"], ["CapKey"], ["Cartly"], ["CellCat", "暖暖猫舍"],
  ["CellGuard"], ["CellScript"], ["CellSweep"], ["Cellula"], ["CKAutomata", "CK Automata"],
  ["CKBadger"], ["CKBolt", "CKBoltNetwork"], ["CKB ClearSign"], ["CKB Cycle Tools"],
  ["CKB Funding Tracker", "CKB 资助追踪器"], ["CKB IDL"], ["CKB KeyWay"], ["CKB Mines"],
  ["CKB Pulse"], ["Ckbup"], ["CrowdCell"], ["Crowdcue"], ["EasyO"], ["ed25519-ccc"],
  ["Fiber Claim Cell"], ["FiberCircle"], ["FiberContinuity"], ["FiberNuts"], ["Fiber Studio Mobile", "Fiber Studio"],
  ["FiberStream Pay"], ["FiberTap"], ["FiberVPN"], ["Fibup"], ["Force Bridge"], ["Godwoken"],
  ["Holdem Bulls"], ["iCKB"], ["KeyMe"], ["MeterNet"], ["MoniMkt"], ["Nervape", "Nervapes"],
  ["Nervos Brain"], ["Nervos Lens"], ["Neuron Wallet"], ["Noir CKB"], ["Omiga"], ["Oppalix"],
  ["Oracell"], ["PagePay"], ["PayDuo"], ["PayMOD"], ["Pocket Node", "PocketNodeCKB"],
  ["Proba"], ["Quantum Purse"], ["QuotaCell", "Quota Cell"], ["RetryToll"], ["ReuseLoop"],
  ["Rosen Bridge"], ["Scryve", "ScryveHQ"], ["Seedsong", "种子唱片"], ["ServiceSeal"],
  ["ShareCut"], ["Sigsheet"], ["Swiftlet"], ["TalkDID"], ["TaskFiber"], ["TicoWorld"],
  ["Tranfr"], ["Trycove"], ["Twine"], ["UTXO Global"], ["UTXOPlay"], ["Vowd"], ["zk-Lock"],
];
export const projectNames: readonly string[] = projects.map(([name]) => name);

const normalize = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[\s‐‑–—-]+/gu, " ").trim();
const aliases = new Map<string, string>();
for (const project of projects) {
  for (const alias of project) {
    const text = normalize(alias);
    aliases.set(text, project[0]);
    aliases.set(text.replaceAll(" ", ""), project[0]);
  }
}

// A name can adjoin Chinese text. A substring of another identifier is not
// a mention. Match longer names first and ignore URLs printed in a summary.
const boundary = String.raw`[^\p{L}\p{M}\p{N}_]|\p{Script=Han}`;
const terms = [...aliases.keys()].sort((a, b) => b.length - a.length)
  .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
const mentions = new RegExp("(?:^|" + boundary + ")(" + terms + ")(?=$|" + boundary + ")", "gu");

export function namedProjects(value: string) {
  const text = normalize(value.replace(/(?:https?:\/\/|www\.)\S+/giu, " "));
  return new Set(Array.from(text.matchAll(mentions), m => aliases.get(m[1])!));
}

function postKey(value: string, expected?: SourceId): string | null {
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const { hostname, pathname } = url;
  if ((!expected || expected === "x") && /^(?:(?:www|mobile)\.)?(?:x|twitter)\.com$/.test(hostname)) {
    const post = pathname.match(/^\/[\w]+\/status\/(\d+)\/?$/);
    if (post) return "x/" + post[1];
  }
  if ((!expected || expected === "reddit") && hostname === "www.reddit.com") {
    const post = pathname.match(/^\/r\/\w+\/comments\/([a-z0-9]+)(?:\/|$)/i);
    if (post) return "reddit/" + post[1].toLowerCase();
  }
  if ((!expected || expected === "nervos-talk") && hostname === "talk.nervos.org") {
    const post = pathname.match(/^\/t\/(?:[^\d/][^/]*\/)?(\d+)(?:\/(\d+))?\/?$/);
    if (post) return "talk/" + post[1] + "/" + (post[2] ?? "1");
  }
  return null;
}

type Match = { date: string; detail: string; urls: string[]; sources: Set<SourceId> };
type Report = Pick<PublishedDiscussionSummary, "windowStart" | "highlights" | "discussionNotes">;
const dayMs = 86_400_000;

export function projectSpotlight(
  items: readonly Topic[], telegram: readonly Pick<TelegramDailySummary, "date" | "paragraphs">[],
  end: string, days: AnalysisWindow, issues: readonly Report[] = [],
) {
  const stop = Date.parse(end) + dayMs;
  const start = stop - days * dayMs;
  // A full feed window has no comparable prior period.
  const earliest = days === 7 ? start - 7 * dayMs : start;
  const projects = new Map<string, Map<string, Match>>();
  const seen = new Set<string>();
  function record(name: string, date: string, detail: string, source: SourceId, url?: string) {
    const byText = projects.get(name) ?? new Map<string, Match>();
    const key = date + "/" + normalize(detail);
    const item: Match = byText.get(key) ?? { date, detail, urls: [], sources: new Set<SourceId>() };
    item.sources.add(source);
    if (url) item.urls.push(url);
    byText.set(key, item);
    projects.set(name, byText);
  }

  function scan(source: SourceId, published: string, detail: string | null, url: string) {
    const time = Date.parse(published);
    if (!detail || !(earliest <= time && time < stop)) return;
    const key = postKey(url, source);
    if (!key || seen.has(key)) return;
    const names = namedProjects(detail);
    if (!names.size) return;
    seen.add(key);
    for (const name of names) record(name, publishedUTC(time), detail, source, url);
  }
  for (const item of items) {
    if (item.source === "telegram") continue;
    scan(item.source, item.publishedAt, item.title, item.url);
    if (item.source === "nervos-talk") {
      for (const reply of item.talkReplies ?? []) scan(item.source, reply.publishedAt, reply.summary, reply.url);
    }
  }
  for (const { date, paragraphs } of telegram) {
    const time = Date.parse(date);
    if (!(earliest <= time && time < stop)) continue;
    const text = new Map<string, string[]>();
    for (const paragraph of paragraphs) {
      for (const name of namedProjects(paragraph)) {
        text.set(name, [...(text.get(name) ?? []), paragraph]);
      }
    }
    for (const [name, parts] of text) {
      if (!seen.has(date + name)) record(name, date, parts.join(" "), "telegram");
      seen.add(date + name);
    }
  }

  const firstDay = publishedUTC(start);
  // A project can be named only in the briefing, e.g. when the public
  // title omits its name. Keep its sources accessible after the ranking.
  const inBriefings = new Set<string>();
  for (const issue of issues) {
    const date = issue.windowStart.slice(0, 10);
    if (date < firstDay || date > end) continue;
    for (const article of issue.highlights) {
      if (!article.urls.some(url => postKey(url))) continue;
      for (const name of namedProjects(article.detail)) {
        inBriefings.add(name);
        if (!projects.has(name)) projects.set(name, new Map());
      }
    }
  }
  const rows = [];
  for (const [name, matches] of projects) {
    const current = [...matches.values()].filter(item => item.date >= firstDay);
    if (!current.length && !inBriefings.has(name)) continue;
    const daily: number[] = Array(days).fill(0);
    for (const item of current) daily[(Date.parse(item.date) - start) / dayMs]++;
    const platforms = [...new Set(current.flatMap(item => [...item.sources]))].sort();
    const previous = days === 7 ? matches.size - current.length : null;
    rows.push({ name, current, daily, platforms, previous });
  }
  return {
    firstDay,
    rows: rows.sort((a, b) => b.current.length - a.current.length ||
      b.platforms.length - a.platforms.length || a.name.localeCompare(b.name, "en")),
  };
}

function publishedUTC(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

// Editorial coverage gives context to a project without adding another
// mention for an already counted source. Limit feedback labels to the
// exact article cited by the editor in the same edition.
export function projectCoverage(
  project: { name: string; current: readonly Match[] },
  issues: readonly Report[], start: string, end: string,
): TopicDay[] {
  const storiesByDay = new Map<string, TopicDay["stories"]>();
  const reported = new Set<string>();
  function add(date: string, detail: string, urls: string[]) {
    const stories = storiesByDay.get(date) ?? [];
    stories.push({ detail, urls });
    storiesByDay.set(date, stories);
  }
  for (const issue of issues) {
    const date = issue.windowStart.slice(0, 10);
    if (date < start || date > end) continue;
    const feedback = issue.discussionNotes?.projectFeedback ?? [];
    for (const highlight of issue.highlights) {
      if (!namedProjects(highlight.detail).has(project.name)) continue;
      const urls = highlight.urls.filter(url => postKey(url));
      if (!urls.length) continue;
      const labels = feedback.filter(entry => entry.project === project.name &&
        entry.sources.some(url => urls.includes(url)));
      if (labels.length) {
        for (const { stance, sources } of labels) {
          const exact = sources.filter(url => urls.includes(url));
          add(date, (stance === "positive" ? "Support" : "Criticism") + " · " + highlight.detail, exact);
          for (const url of exact) reported.add(postKey(url)!);
        }
      } else {
        add(date, "In the briefing · " + highlight.detail, urls);
        for (const url of urls) reported.add(postKey(url)!);
      }
    }
  }
  for (const item of project.current) {
    const urls = item.urls.filter(url => !reported.has(postKey(url)!));
    if (urls.length) add(item.date, item.detail, urls);
    if (item.sources.has("telegram")) add(item.date, item.detail, []);
  }
  return [...storiesByDay].sort(([a], [b]) => b.localeCompare(a)).map(([date, stories]) => ({ date, stories }));
}

// Search can match part of a name or handle. Counting mentions above still
// uses exact, bounded terms so an abbreviated search never changes totals.
export function filterProjects(rows: ReturnType<typeof projectSpotlight>["rows"], query: string, platform: string, sort: string) {
  const part = normalize(query).replace(/^@/, "").replaceAll(" ", "");
  const matches = new Set<string>();
  if (part) {
    for (const [alias, canonical] of aliases) {
      if (alias.includes(part)) matches.add(canonical);
    }
  }
  const filtered = rows.filter(row => (!part || matches.has(row.name)) &&
    (!platform || (platform === "briefing" ? !row.platforms.length : row.platforms.some(source => source === platform))));
  if (sort === "name") filtered.sort((a, b) => a.name.localeCompare(b.name, "en"));
  if (sort === "platforms") filtered.sort((a, b) => b.platforms.length - a.platforms.length);
  return filtered;
}
