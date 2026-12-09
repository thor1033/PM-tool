/** Sprints, read from the plan rather than stored beside it.
 *
 *  A sprint is a fixed window of time, so the only thing kept is the
 *  calendar: when the first sprint starts and how many weeks each one runs.
 *  It lives in the project's free-form settings under `sprints`, so it needs
 *  no migration and agents read it the same way:
 *
 *    settings.sprints = { start: "2026-12-07", weeks: 2 }
 *
 *  Which tasks are in a sprint is never stored. It follows from the dates the
 *  tasks already carry:
 *
 *    - open work is in the sprint its planned end date falls in. Committing a
 *      task to a sprint is setting that date; there is no second list to keep
 *      in step with the task.
 *    - finished work is in the sprint it was finished in, whatever date it
 *      was planned for, so a sprint shows what actually got done in it.
 *
 *  Everything below is pure and takes plain YYYY-MM-DD strings. */

import type { Task } from "@/lib/types";
import { isOngoing } from "@/lib/task-kinds";

export interface SprintCalendar {
  /** The first day of sprint 1, a Monday by convention. */
  start: string;
  weeks: number;
}

export interface Sprint {
  number: number;
  /** First and last calendar day; the window covers the closing weekend so
   *  work finished on a Sunday still counts. */
  start: string;
  end: string;
  /** The last working day: the date a task committed to the sprint gets. */
  due: string;
}

const DAY = 86_400_000;

function parse(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

function fmt(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addDays(iso: string, n: number): string {
  const d = parse(iso);
  d.setDate(d.getDate() + n);
  return fmt(d);
}

/** Whole days from a to b, safe across daylight-saving changes. */
function dayDiff(a: string, b: string): number {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / DAY);
}

/** The Monday of the week a date falls in. */
export function mondayOf(iso: string): string {
  return addDays(iso, -((parse(iso).getDay() + 6) % 7));
}

/** The sprint calendar, read defensively. Null until someone sets one. */
export function sprintCalendar(settings: unknown): SprintCalendar | null {
  const s = (settings as { sprints?: Partial<SprintCalendar> } | null | undefined)?.sprints;
  if (!s || typeof s.start !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s.start)) return null;
  const weeks = Number(s.weeks);
  return { start: s.start, weeks: Number.isInteger(weeks) && weeks >= 1 && weeks <= 6 ? weeks : 2 };
}

/** The full settings blob with the sprint calendar set. Everything else is kept. */
export function withSprintCalendar(settings: unknown, cal: SprintCalendar): Record<string, unknown> {
  const base = (settings as Record<string, unknown> | null | undefined) ?? {};
  return { ...base, sprints: { start: cal.start, weeks: cal.weeks } };
}

export function sprintByNumber(cal: SprintCalendar, n: number): Sprint {
  const len = cal.weeks * 7;
  const start = addDays(cal.start, (n - 1) * len);
  const end = addDays(start, len - 1);
  return { number: n, start, end, due: addDays(end, -2) };
}

/** The sprint a date falls in. Dates before sprint 1 give 0 or less. */
export function sprintNumberOf(cal: SprintCalendar, iso: string): number {
  return Math.floor(dayDiff(cal.start, iso) / (cal.weeks * 7)) + 1;
}

/** Working days in the sprint, and which of them today is (0 before it
 *  starts, the total once it is over). Weekends are not counted. */
export function sprintDay(sprint: Sprint, today: string): { day: number; of: number; week: number } {
  let of = 0;
  let day = 0;
  for (let d = sprint.start; d <= sprint.end; d = addDays(d, 1)) {
    const wd = parse(d).getDay();
    if (wd === 0 || wd === 6) continue;
    of++;
    if (d <= today) day = of;
  }
  const week = today < sprint.start ? 0 : Math.min(Math.floor(dayDiff(sprint.start, today) / 7) + 1, Math.ceil(of / 5));
  return { day, of, week };
}

const within = (iso: string, s: Sprint) => !!iso && iso.slice(0, 10) >= s.start && iso.slice(0, 10) <= s.end;

/** Ongoing work never finishes, so it carries no end date and cannot be
 *  committed to a sprint. */
export const sprintable = (t: Pick<Task, "kind">) => !isOngoing(t.kind);

/** Is this task part of the sprint, by the rules in the header. */
export function inSprint(t: Pick<Task, "status" | "end" | "completedOn" | "kind">, s: Sprint): boolean {
  if (!sprintable(t)) return false;
  if (t.status === "done") return within(t.completedOn ?? "", s);
  return within(t.end ?? "", s);
}

// ── the board ───────────────────────────────────────────────────────────────
//
// The sprint board places every open task exactly once, relative to the
// sprint being looked at: not in a sprint yet, in this one (split by status),
// or in a later one. Finished work shows only in the sprint it was finished
// in. Nothing can be on the board twice, and nothing open is missing from it.

export interface SprintBoardData {
  /** Open work whose date passed before the current sprint began. */
  pastDue: Task[];
  /** Open work with no date at all. */
  noDate: Task[];
  todo: Task[];
  doing: Task[];
  done: Task[];
  /** The next few sprints after the one being looked at, and what is planned in each. */
  later: { sprint: Sprint; tasks: Task[] }[];
  /** Open work planned further out than the sprints in `later`. */
  beyond: number;
}

const byPriority = (a: Task, b: Task) => Number(b.priority) - Number(a.priority);
const byEnd = (a: Task, b: Task) => (a.end || "").localeCompare(b.end || "");

export function boardFor(tasks: Task[], cal: SprintCalendar, n: number, today: string, ahead = 3): SprintBoardData {
  const viewed = sprintByNumber(cal, n);
  const current = sprintByNumber(cal, Math.max(1, sprintNumberOf(cal, today)));
  const later = Array.from({ length: ahead }, (_, i) => ({ sprint: sprintByNumber(cal, n + 1 + i), tasks: [] as Task[] }));
  const lastEnd = later.length ? later[later.length - 1].sprint.end : viewed.end;
  const out: SprintBoardData = { pastDue: [], noDate: [], todo: [], doing: [], done: [], later, beyond: 0 };

  for (const t of tasks) {
    if (!sprintable(t)) continue;
    if (inSprint(t, viewed)) {
      (t.status === "done" ? out.done : t.status === "inprogress" ? out.doing : out.todo).push(t);
      continue;
    }
    if (t.status === "done") continue;
    const end = (t.end ?? "").slice(0, 10);
    if (!end) out.noDate.push(t);
    else if (end < current.start) out.pastDue.push(t);
    else if (end > viewed.end) {
      const pad = later.find((l) => within(end, l.sprint));
      if (pad) pad.tasks.push(t);
      else if (end > lastEnd) out.beyond++;
    }
  }

  out.todo.sort((a, b) => byPriority(a, b) || byEnd(a, b));
  out.doing.sort((a, b) => byPriority(a, b) || byEnd(a, b));
  out.done.sort((a, b) => (b.completedOn || "").localeCompare(a.completedOn || ""));
  out.pastDue.sort((a, b) => byPriority(a, b) || byEnd(a, b));
  // Work already under way comes before work nobody has picked up.
  out.noDate.sort((a, b) => byPriority(a, b) || Number(b.status === "inprogress") - Number(a.status === "inprogress"));
  later.forEach((l) => l.tasks.sort(byPriority));
  return out;
}

/** Where a task can be put on the board. */
export type Target =
  | { kind: "unplanned" }
  | { kind: "todo" | "doing" | "done"; sprint: Sprint }
  | { kind: "later"; sprint: Sprint };

type Patch = Record<string, unknown>;

/** The one write that puts a task in a place on the board, or null when it
 *  is already there. A move only ever touches the task's own end date and
 *  status; the server's date rules then do the rest (a start date when work
 *  begins, a completion date when it is done). */
export function moveTo(t: Pick<Task, "status" | "end">, target: Target): Patch | null {
  const patch: Patch = {};
  const end = (t.end ?? "").slice(0, 10);
  // Finished work put back anywhere but Done is open again.
  const reopen = () => { if (t.status === "done") patch.status = "backlog"; };
  switch (target.kind) {
    case "unplanned":
      if (end) patch.end = "";
      reopen();
      break;
    case "todo":
      if (t.status !== "backlog") patch.status = "backlog";
      if (!within(end, target.sprint)) patch.end = target.sprint.due;
      break;
    case "doing":
      if (t.status !== "inprogress") patch.status = "inprogress";
      if (!within(end, target.sprint)) patch.end = target.sprint.due;
      break;
    case "done":
      if (t.status !== "done") patch.status = "done";
      // A planned date that is already there is kept, so the gap between
      // plan and finish stays on record.
      if (!end) patch.end = target.sprint.due;
      break;
    case "later":
      if (!within(end, target.sprint)) patch.end = target.sprint.due;
      reopen();
      break;
  }
  return Object.keys(patch).length ? patch : null;
}

/** Make one person the task's owner, or nobody. Null when nothing changes. */
export function giveTo(t: Pick<Task, "assignees">, name: string | null): Patch | null {
  const now = t.assignees ?? [];
  const next = name ? [name] : [];
  return now.length === next.length && now.every((x, i) => x === next[i]) ? null : { assignees: next };
}

/** The write that undoes a patch. A status change also moved the dates the
 *  server derives from it, so those are put back explicitly too. */
export function revertOf(t: Task, patch: Patch): Patch {
  const keys = new Set(Object.keys(patch));
  if (keys.has("status")) { keys.add("start"); keys.add("completedOn"); }
  const row = t as unknown as Record<string, unknown>;
  return Object.fromEntries([...keys].map((k) => [k, row[k] ?? ""]));
}
