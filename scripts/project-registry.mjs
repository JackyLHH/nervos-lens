import { execFileSync } from "node:child_process";
import { lstat, readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { normalizeProjectText } from "../lib/project-spotlight.ts";

export const registryPath = "data/project-registry.json";
const key = text => normalizeProjectText(text).replaceAll(" ", "");
const generic = new Set(["fiber", "nervos", "ckb", "spark", "held", "dao", "wallet", "testnet",
  "mainnet", "token", "blockchain", "bitcoin", "nft", "demo", "ckbdao", "github", "network"]);
const term = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} ._+&-]{1,63}$/u;
const publicPost = /^https:\/\/(?:talk\.nervos\.org\/t\/[1-9]\d*(?:\/[1-9]\d*)?|github\.com\/[a-zA-Z0-9-]+\/[\w-][\w.-]*|x\.com\/\w{1,15}\/status\/\d+|www\.reddit\.com\/r\/\w+\/comments\/[a-z0-9]+\/)$/;
const validDay = day => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)
  && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;

function checkLabel(label) {
  if (typeof label !== "string" || !term.test(label) || label !== label.trim() || generic.has(key(label))
    || !/\p{L}/u.test(label) || key(label).length < 2) throw Error("Invalid or ambiguous project name or alias.");
}

// An alias addition is a new entry under the exact old canonical name.
// Never remove a name just because its last mention is outside the feed window.
export function validateRegistry(registry) {
  if (!Array.isArray(registry?.seed) || !Array.isArray(registry.entries)
    || Object.keys(registry).length !== 2) throw Error("Invalid project registry.");
  const owners = new Map();
  const repositories = new Map();
  for (const [name, ...aliases] of registry.seed) {
    for (const label of [name, ...aliases]) {
      if (owners.has(key(label)) && owners.get(key(label)) !== name) throw Error("Conflicting seed names.");
      owners.set(key(label), name);
    }
  }
  for (const entry of registry.entries) {
    const { day, name, aliases, sources } = entry;
    if (Object.keys(entry).length !== 4 || !validDay(day) || !Array.isArray(aliases)
      || !Array.isArray(sources) || !sources.length || sources.length > 4 || new Set(sources).size !== sources.length
      || !sources.every(url => typeof url === "string" && url.length <= 200 && publicPost.test(url))) {
      throw Error("Expected a dated project with aliases and canonical public references.");
    }
    checkLabel(name);
    const existing = owners.get(key(name));
    if (existing && (existing !== name || !aliases.length)) throw Error("Duplicate project name or alias: " + name);
    owners.set(key(name), name);
    for (const alias of aliases) {
      checkLabel(alias);
      if (owners.has(key(alias))) throw Error("Duplicate project alias: " + alias);
      owners.set(key(alias), name);
    }
    for (const source of sources) {
      if (!source.startsWith("https://github.com/")) continue;
      const repo = source.toLowerCase().replace(/\.git$/, "");
      if (repositories.has(repo) && repositories.get(repo) !== name) throw Error("Repository already registered.");
      repositories.set(repo, name);
    }
  }
}

export function validateAppend(base, next, day) {
  validateRegistry(next);
  const added = next.entries.slice(base.entries.length);
  if (!isDeepStrictEqual(next.seed, base.seed) || !isDeepStrictEqual(next.entries.slice(0, base.entries.length), base.entries)
    || !added.length || added.some(entry => entry.day !== day)) {
    throw Error("Only append verified projects and aliases for the reporting day.");
  }
  return added.length;
}

export async function checkRegistryPublication(base, candidate) {
  const start = candidate.issues[0]?.windowStart;
  if (!start || (base.issues.length && start <= base.issues[0].windowStart)) {
    throw Error("A registry addition requires a new edition.");
  }
  if (!(await lstat(registryPath)).isFile()) throw Error("Expected a regular project registry.");
  // CI provides the PR's exact base. Locally use the same baseline as the staged diff.
  const ref = process.env.BASE_SHA || "origin/main";
  const previous = JSON.parse(execFileSync("git", ["show", ref + ":" + registryPath], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }));
  const content = await readFile(registryPath, "utf8");
  const next = JSON.parse(content);
  if (content !== serializeRegistry(next)) throw Error("Use the generated project registry without manual edits.");
  return validateAppend(previous, next, start.slice(0, 10));
}

export function serializeRegistry(data) {
  return JSON.stringify(data, null, 2) + "\n";
}
