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

/** Open work whose planned end fell before this sprint began: committed
 *  earlier and not finished. */
export function overdueBefore(t: Pick<Task, "status" | "end" | "kind">, s: Sprint): boolean {
  return sprintable(t) && t.status !== "done" && !!t.end && t.end.slice(0, 10) < s.start;
}

/** Open work with no date at all: known, but not yet committed anywhere. */
export function unplanned(t: Pick<Task, "status" | "end" | "kind">): boolean {
  return sprintable(t) && t.status !== "done" && !t.end;
}
