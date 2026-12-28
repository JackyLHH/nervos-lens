// Keep Pulse's own order. Never send the raw events or avatars to the browser.
export type PulseProject = { repo: string; organisation: string | null };
type Rankings = { projects: PulseProject[]; people: string[] };
export type PulseMonth = {
  updates: number; people: number; projects: number;
  repos: { name: string; updates: number }[];
  contributors: { name: string; updates: number }[];
};
export type DeveloperActivitySnapshot = {
  asOf: string;
  day: Rankings;
  month?: PulseMonth;
  news: (PulseProject & { description: string })[];
};

const organisations = new Map([
  ["nervosnetwork", "Nervos core"], ["ckb-devrel", "CKB DevRel"],
  ["Nervos-Community-Catalyst", "Community Catalyst"], ["ckb-js", "CKB JS"],
  ["cryptape", "Cryptape"], ["nervina-labs", "Nervina Labs"],
  ["sporeprotocol", "Spore"], ["utxostack", "UTXO Stack"],
]);

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function login(value: unknown): value is string {
  return typeof value === "string" && /^[a-z\d][a-z\d-]{0,38}$/i.test(value);
}

function project(repo: unknown, group: unknown): PulseProject | null {
  if (typeof repo !== "string") return null;
  const parts = repo.split("/");
  if (parts.length !== 2 || !login(parts[0]) || !/^[\w.-]{1,100}$/.test(parts[1]) || /^\.+$/.test(parts[1])) return null;
  const label = typeof group === "string" && group.trim() ? group.trim().slice(0, 80) : parts[0];
  return { repo, organisation: label === "builders" ? null : organisations.get(label) ?? label };
}

// The published board is Pulse's rolling 24-hour view on the morning after
// the reporting day. Neither the monthly board nor raw event data belongs here.
export function isEditionActivity(value: unknown, windowEnd: number): value is DeveloperActivitySnapshot {
  if (!record(value) || Object.keys(value).length !== 3 || typeof value.asOf !== "string"
    || !record(value.day) || Object.keys(value.day).length !== 2) return false;
  const asOf = Date.parse(value.asOf);
  if (!Number.isFinite(asOf) || new Date(asOf).toISOString() !== value.asOf
    || !(asOf >= windowEnd && asOf < windowEnd + 86_400_000) || asOf > Date.now() + 60_000) return false;
  const plain = (text: unknown, max: number) => typeof text === "string" && text.length <= max
    && text.trim() === text && !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(text);
  const projects = (items: unknown, news: boolean) => {
    if (!Array.isArray(items) || items.length > (news ? 4 : 5)) return false;
    const seen = new Set<string>();
    for (const item of items) {
      if (!record(item) || Object.keys(item).length !== (news ? 3 : 2) || typeof item.repo !== "string"
        || !project(item.repo, null) || seen.has(item.repo.toLowerCase())
        || (item.organisation !== null && (!item.organisation || !plain(item.organisation, 80)))
        || (news && !plain(item.description, 140))) return false;
      seen.add(item.repo.toLowerCase());
    }
    return true;
  };
  const { people } = value.day;
  return Array.isArray(people) && people.length <= 5 && people.every(login)
    && new Set(people.map(name => name.toLowerCase())).size === people.length
    && projects(value.day.projects, false) && projects(value.news, true);
}

// Keep the initial edition's edited copy while the same repositories are new.
const introductions = new Map([
  ["NSEVEjk0/vouch", "Uses Fiber hold invoices to guarantee paid replies."],
  ["Supercoolkayy/fanrelay-fiber", "Rewards musicians and promoters separately for song campaigns."],
  ["xElvolution/pulsepos", "Splits sales revenue at checkout and streams wages over Fiber."],
]);

function description(repo: string, value: unknown) {
  const text = introductions.get(repo) ?? (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
  const sentence = text.match(/^.{1,139}?[.!?](?=\s|$)/)?.[0];
  if (sentence || text.length <= 140) return sentence ?? text;
  return text.slice(0, 139).replace(/\s+\S*$/, "") + "…";
}

export async function fetchDeveloperActivity() {
  const response = await fetch("https://pulse.lusocryptolabs.com/api/state", {
    cache: "no-store", signal: AbortSignal.timeout(15000), redirect: "error",
  });
  if (!response.ok) throw new Error(`CKB Pulse returned ${response.status}`);
  return parseDeveloperActivity(await response.json());
}

// A missing or malformed monthly panel must not take down the daily edition.
function monthStats(value: unknown): PulseMonth | undefined {
  const isCount = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0;
  if (!record(value) || !record(value.stats) || !Array.isArray(value.repos) || !Array.isArray(value.people)) return;
  const { updates, people, projects } = value.stats;
  if (!isCount(updates) || !isCount(people) || !isCount(projects)) return;
  const take = (rows: unknown[], repo: boolean) => {
    const seen = new Set<string>();
    return rows.flatMap(row => {
      if (!Array.isArray(row)) return [];
      const [name, n] = row;
      if (typeof name !== "string" || !(repo ? project(name, null) : login(name)) ||
          !isCount(n) || n > updates || seen.has(name.toLowerCase())) return [];
      seen.add(name.toLowerCase());
      return [{ name, updates: n }];
    }).slice(0, 5);
  };
  const repos = take(value.repos, true);
  const contributors = take(value.people, false);
  if ((projects && !repos.length) || (people && !contributors.length)) return;
  return { updates, people, projects, repos, contributors };
}

function rankings(period: unknown, groups: Map<string, unknown>): Rankings {
  if (!record(period) || !Array.isArray(period.repos) || !Array.isArray(period.people)) {
    throw new Error("Invalid CKB Pulse rankings");
  }
  const projects: PulseProject[] = [];
  const people: string[] = [];
  for (const row of period.repos) {
    if (!Array.isArray(row)) continue;
    const item = project(row[0], groups.get(row[0]));
    if (item) projects.push(item);
    if (projects.length === 5) break;
  }
  for (const row of period.people) {
    if (Array.isArray(row) && login(row[0])) people.push(row[0]);
    if (people.length === 5) break;
  }
  return { projects, people };
}

function newProjects(rows: unknown[], weekly = false) {
  // Pulse lists new repositories separately, newest first over 14 days.
  const news: DeveloperActivitySnapshot["news"] = [];
  const seen = new Set<string>();
  for (const entry of rows) {
    if (!record(entry)) continue;
    const item = project(entry.name, entry.group);
    if (!item) continue;
    const key = item.repo.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    news.push({ ...item, description: weekly ? "" : description(item.repo, entry.desc) });
    if (news.length === (weekly ? 8 : 4)) break;
  }
  return news;
}

export type WeeklyDeveloperActivity = Pick<DeveloperActivitySnapshot, "asOf" | "news"> & {
  week: Rankings; source: string;
};

export function weeklyDeveloperActivity(data: {
  asOf: string; source: string; rankings: unknown; groups: Record<string, string>;
  news: { name: string; desc: string }[];
}): WeeklyDeveloperActivity {
  const groups = new Map(Object.entries(data.groups));
  return {
    asOf: data.asOf, source: data.source,
    week: rankings(data.rankings, groups),
    news: newProjects(data.news.map(row => ({ ...row, group: groups.get(row.name) })), true),
  };
}

export function parseDeveloperActivity(data: unknown): DeveloperActivitySnapshot {
  if (!record(data) || !record(data.leaders) || !Array.isArray(data.repos) || !Array.isArray(data.news)
    || typeof data.now !== "string" || !Number.isFinite(Date.parse(data.now))) {
    throw new Error("Invalid CKB Pulse snapshot");
  }
  const groups = new Map<string, unknown>();
  for (const repo of data.repos) {
    if (record(repo) && typeof repo.name === "string") groups.set(repo.name, repo.group);
  }

  const month = monthStats(data.leaders.month);
  return {
    asOf: new Date(data.now).toISOString(),
    ...(month && { month }),
    day: rankings(data.leaders.day, groups), news: newProjects(data.news),
  };
}
