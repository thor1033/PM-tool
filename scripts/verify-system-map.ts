/** Checks docs/system-map/system-map.json for the mistakes that would make
 *  it useless as a source of truth: a function with two owners or none
 *  (without a pending decision), a reference to a system that does not
 *  exist, or a missing "today" status. Run with `npm run verify:system-map`. */

import { readFileSync } from "node:fs";
import { join } from "node:path";

type Status = "works" | "partly" | "planned" | "none";
const STATUSES: Status[] = ["works", "partly", "planned", "none"];

const file = join(process.cwd(), "docs", "system-map", "system-map.json");
const map = JSON.parse(readFileSync(file, "utf8"));
const errors: string[] = [];
const fail = (msg: string) => errors.push(msg);

const systems: string[] = (map.systems ?? []).map((s: { id: string }) => s.id);
const groups: string[] = (map.groups ?? []).map((g: { id: string }) => g.id);
const isSystem = (id: unknown) => typeof id === "string" && systems.includes(id);

function uniqueIds(list: { id?: string }[] | undefined, what: string) {
  const seen = new Set<string>();
  for (const item of list ?? []) {
    if (!item.id) fail(`${what}: an entry has no id`);
    else if (seen.has(item.id)) fail(`${what}: duplicate id "${item.id}"`);
    else seen.add(item.id);
  }
}

uniqueIds(map.systems, "systems");
uniqueIds(map.capabilities, "capabilities");
uniqueIds(map.settings, "settings");
uniqueIds(map.connections, "connections");
uniqueIds(map.connectedUi, "connectedUi");

for (const c of map.capabilities ?? []) {
  const at = `capability "${c.id}"`;
  if (!groups.includes(c.group)) fail(`${at}: unknown group "${c.group}"`);
  if (!c.name || !c.why) fail(`${at}: needs a name and a why`);
  if (c.owner === null) {
    if (!c.decision) fail(`${at}: has no owner, so it needs a "decision"`);
    if (c.proposedOwner && !isSystem(c.proposedOwner)) fail(`${at}: unknown proposedOwner "${c.proposedOwner}"`);
  } else if (!isSystem(c.owner)) {
    fail(`${at}: unknown owner "${c.owner}"`);
  }
  if (!Array.isArray(c.uses)) fail(`${at}: "uses" must be a list`);
  for (const u of c.uses ?? []) {
    if (!isSystem(u)) fail(`${at}: unknown system "${u}" in uses`);
    if (u === c.owner) fail(`${at}: the owner cannot also be in uses`);
  }
  for (const s of systems) {
    if (!STATUSES.includes(c.today?.[s])) fail(`${at}: today.${s} must be one of ${STATUSES.join(", ")}`);
  }
  for (const k of Object.keys(c.notes ?? {})) {
    if (!isSystem(k)) fail(`${at}: note for unknown system "${k}"`);
  }
}

for (const s of map.settings ?? []) {
  const at = `setting "${s.id}"`;
  if (s.storedIn !== "each" && !isSystem(s.storedIn)) fail(`${at}: unknown storedIn "${s.storedIn}"`);
  for (const k of [...(s.editedFrom ?? []), ...(s.takesEffectIn ?? [])]) {
    if (!isSystem(k)) fail(`${at}: unknown system "${k}"`);
  }
  if (!["company", "project", "personal"].includes(s.scope)) fail(`${at}: scope must be company, project or personal`);
  if (!STATUSES.includes(s.today)) fail(`${at}: today must be one of ${STATUSES.join(", ")}`);
}

for (const c of map.connections ?? []) {
  const at = `connection "${c.id}"`;
  const ends: unknown[] = c.between ?? [];
  if (ends.length !== 2) fail(`${at}: "between" must name two ends`);
  for (const e of ends) if (e !== "customer" && !isSystem(e)) fail(`${at}: unknown end "${e}"`);
  if (!STATUSES.includes(c.today)) fail(`${at}: today must be one of ${STATUSES.join(", ")}`);
}

for (const u of map.connectedUi ?? []) {
  if (!STATUSES.includes(u.today)) fail(`connectedUi "${u.id}": today must be one of ${STATUSES.join(", ")}`);
}

if (errors.length) {
  console.error(`system-map.json has ${errors.length} problem(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(
  `system-map.json is valid: ${systems.length} systems, ${map.capabilities.length} functions, ` +
    `${map.settings.length} settings, ${map.connections.length} connections.`,
);
