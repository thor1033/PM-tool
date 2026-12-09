"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, ChevronDown, Settings2, Plus, ArrowRight, X, Star, AlertTriangle } from "lucide-react";
import { useUpdateEntity, useUpdateProject } from "@/lib/api/hooks";
import type { Task, WorkingSet } from "@/lib/types";
import { assigneesOf, initials, fmtD, statusVar, todayISO } from "@/lib/tasks";
import { peopleOf } from "@/lib/people";
import { accentVar } from "@/lib/colors";
import {
  sprintCalendar, withSprintCalendar, sprintByNumber, sprintNumberOf, sprintDay, mondayOf, addDays,
  inSprint, overdueBefore, unplanned, type Sprint, type SprintCalendar,
} from "@/lib/sprints";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/* The sprint view keeps nothing of its own. Every task on it is read from the
 * plan, and every action on it writes one of the task's existing fields:
 * committing work sets its planned end date, moving it on sets a later one,
 * and the status dot is the task's status. See lib/sprints.ts for the rules.
 *
 * The view has two moods. With nothing committed it is a planning screen:
 * the open work sits in front, ready to be added. Once work is committed the
 * sprint takes over: what each person is working on now is the loudest thing
 * on the page, and the planning list folds away until someone asks for it. */

const STATUS_ORDER: Record<string, number> = { inprogress: 0, backlog: 1, done: 2 };
const NEXT_STATUS: Record<string, string> = { backlog: "inprogress", inprogress: "done", done: "backlog" };
const STATUS_LABEL: Record<string, string> = { backlog: "To do", inprogress: "In progress", done: "Done" };
const UNASSIGNED = "__unassigned";
const WEEKDAY = ["S", "M", "T", "W", "T", "F", "S"];

const range = (s: Sprint) => `${fmtD(s.start)} – ${fmtD(s.due)}`;
const focusRing = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export function SprintView({
  ws, projectId, filtered, onEdit,
}: {
  ws: WorkingSet; projectId: string; filtered: Task[]; onEdit: (t: Task) => void;
}) {
  const cal = sprintCalendar(ws.project.settings);
  if (!cal) return <SprintSetup ws={ws} projectId={projectId} />;
  return <SprintBoard ws={ws} projectId={projectId} filtered={filtered} onEdit={onEdit} cal={cal} />;
}

// ── first use: set the calendar ─────────────────────────────────────────────

function SprintSetup({ ws, projectId }: { ws: WorkingSet; projectId: string }) {
  return (
    <div className="mx-auto max-w-lg rounded-[var(--radius-lg)] border bg-[var(--panel)] p-8">
      <h2 className="font-serif-display text-[26px] font-medium tracking-tight">Set the sprint calendar</h2>
      <p className="text-muted-foreground mt-2 text-[14.5px] leading-relaxed">
        A sprint shows the work whose planned end date falls inside it, and the work finished during it.
        Nothing extra is stored about tasks. Only the calendar is saved, in the project settings.
      </p>
      <CalendarForm ws={ws} projectId={projectId} initial={{ start: mondayOf(todayISO()), weeks: 2 }} submitLabel="Start sprints" />
    </div>
  );
}

function CalendarForm({
  ws, projectId, initial, submitLabel, onDone,
}: {
  ws: WorkingSet; projectId: string; initial: SprintCalendar; submitLabel: string; onDone?: () => void;
}) {
  const updateProject = useUpdateProject(projectId);
  const [start, setStart] = useState(initial.start);
  const [weeks, setWeeks] = useState(initial.weeks);
  // Sprints start on a Monday, so a date picked mid-week is moved back to it
  // rather than silently producing sprints that run Wednesday to Tuesday.
  const monday = start ? mondayOf(start) : "";
  function save() {
    if (!monday) return;
    updateProject.mutate(
      { settings: withSprintCalendar(ws.project.settings, { start: monday, weeks }) },
      { onError: (e) => toast.error((e as Error).message), onSuccess: () => onDone?.() },
    );
  }
  return (
    <div className="mt-6 space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1.5">
          <span className="block text-[13px] font-semibold">Sprint 1 starts</span>
          <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="space-y-1.5">
          <span className="block text-[13px] font-semibold">Length</span>
          <select
            value={weeks}
            onChange={(e) => setWeeks(Number(e.target.value))}
            className="h-9 w-full rounded-[var(--radius-sm)] border bg-transparent px-3 text-[14px]"
          >
            {[1, 2, 3, 4].map((w) => <option key={w} value={w}>{w} week{w > 1 ? "s" : ""}</option>)}
          </select>
        </label>
      </div>
      {monday && monday !== start && (
        <p className="text-muted-foreground text-[13px]">Sprints start on a Monday, so this begins on {fmtD(monday)}.</p>
      )}
      <Button onClick={save} disabled={!monday || updateProject.isPending}>{submitLabel}</Button>
    </div>
  );
}

// ── the board ───────────────────────────────────────────────────────────────

function SprintBoard({
  ws, projectId, filtered, onEdit, cal,
}: {
  ws: WorkingSet; projectId: string; filtered: Task[]; onEdit: (t: Task) => void; cal: SprintCalendar;
}) {
  const update = useUpdateEntity(projectId, "tasks");
  const today = todayISO();
  const current = Math.max(1, sprintNumberOf(cal, today));
  const [n, setN] = useState(current);
  const sprint = sprintByNumber(cal, n);
  const next = sprintByNumber(cal, n + 1);
  const isPast = sprint.end < today;
  const isCurrent = !isPast && sprint.start <= today;

  // Plain filters over a few hundred tasks, recomputed each render: cheaper
  // than keeping memoised copies in step with the sprint being looked at.
  const catMap = new Map(ws.categories.map((c) => [c.id, c]));

  const inThis = filtered.filter((t) => inSprint(t, sprint));
  // Only worth raising on the sprint being worked now: looking back at an old
  // sprint, or ahead to the next, this list says nothing about that sprint.
  const overdue = isCurrent ? filtered.filter((t) => overdueBefore(t, sprint)) : [];
  const pool = isPast
    ? []
    : filtered
        .filter(unplanned)
        .sort((a, b) => Number(b.priority) - Number(a.priority) || (a.status === "inprogress" ? -1 : 0) - (b.status === "inprogress" ? -1 : 0));
  const committed = inThis.length > 0;

  const counts = { done: 0, inprogress: 0, backlog: 0 } as Record<string, number>;
  inThis.forEach((t) => { counts[t.status] = (counts[t.status] ?? 0) + 1; });

  // One lane per person, including people with nothing in the sprint: seeing
  // that someone has no work planned is as much the point as seeing what the
  // others have. A task owned by two people shows in both lanes.
  const lanes = (() => {
    const people = peopleOf(ws);
    const byName = new Map<string, Task[]>(people.map((p) => [p.name, []]));
    const unassigned: Task[] = [];
    for (const t of inThis) {
      const who = assigneesOf(t);
      if (who.length === 0) unassigned.push(t);
      for (const name of who) byName.set(name, [...(byName.get(name) ?? []), t]);
    }
    const sort = (list: Task[]) =>
      [...list].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || Number(b.priority) - Number(a.priority) || (a.end || "").localeCompare(b.end || ""));
    const out = [...byName.entries()].map(([name, tasks]) => ({
      key: name, name, color: people.find((p) => p.name === name)?.color ?? null, tasks: sort(tasks),
    }));
    if (unassigned.length) out.push({ key: UNASSIGNED, name: "Unassigned", color: null, tasks: sort(unassigned) });
    return out;
  })();

  function setEnd(t: Task, end: string, message: string) {
    update.mutate(
      { id: t.id, data: { end } },
      { onError: (e) => toast.error((e as Error).message), onSuccess: () => toast.success(message) },
    );
  }
  const commit = (t: Task) => setEnd(t, sprint.due, `Added to sprint ${sprint.number}`);
  const moveOn = (t: Task) => setEnd(t, next.due, `Moved to sprint ${next.number}`);
  const release = (t: Task) => setEnd(t, "", "Taken out of the sprint");
  const advance = (t: Task) =>
    update.mutate(
      { id: t.id, data: { status: NEXT_STATUS[t.status] ?? "inprogress" } },
      { onError: (e) => toast.error((e as Error).message) },
    );

  const rowProps = { catMap, sprint, today, onEdit, onAdvance: advance };
  const laneActions = (t: Task) =>
    t.status !== "done" && !isPast ? (
      <>
        <RowAction label={`Move to sprint ${next.number}`} onClick={() => moveOn(t)}><ArrowRight className="size-3.5" /></RowAction>
        <RowAction label="Take out of the sprint (clears the end date)" onClick={() => release(t)}><X className="size-3.5" /></RowAction>
      </>
    ) : null;

  return (
    <div className="space-y-8">
      {/* ── which sprint, and where we are in it ── */}
      <header className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div>
            <h2 className="font-serif-display text-[34px] leading-none font-medium tracking-tight">Sprint {sprint.number}</h2>
            <p className="text-muted-foreground mt-2 text-[14px]">
              <span className="font-mono tabular-nums">{range(sprint)}</span>
              <span className="mx-2 opacity-50">·</span>
              {isCurrent ? "Running now" : isPast ? "Finished" : `Starts in ${Math.round((+new Date(sprint.start) - +new Date(today)) / 86_400_000)} days`}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {n !== current && (
              <Button variant="ghost" size="sm" onClick={() => setN(current)}>This sprint</Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setN((v) => Math.max(1, v - 1))} disabled={n <= 1} aria-label="Previous sprint">
              <ChevronLeft className="size-4" />
            </Button>
            <Button variant="outline" size="sm" onClick={() => setN((v) => v + 1)} aria-label="Next sprint">
              <ChevronRight className="size-4" />
            </Button>
            <CalendarPopover ws={ws} projectId={projectId} cal={cal} />
          </div>
        </div>

        <div className="grid gap-x-10 gap-y-4 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <DayStrip sprint={sprint} today={today} />
          {committed && <StatusBar counts={counts} total={inThis.length} />}
        </div>
      </header>

      {/* ── committed earlier, still open ── */}
      {overdue.length > 0 && (
        <Overdue tasks={overdue} rowProps={rowProps} onCommit={commit} onRelease={release} sprint={sprint} />
      )}

      {/* ── one lane per person ── */}
      {committed || !isPast ? (
        <div className="grid gap-x-8 gap-y-10" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}>
          {lanes.map((lane) => (
            <Lane key={lane.key} lane={lane} rowProps={rowProps} actions={laneActions} planning={!committed} />
          ))}
        </div>
      ) : (
        <p className="text-muted-foreground border-t pt-6 text-[14px]">Nothing was planned or finished in this sprint.</p>
      )}

      {/* ── open work with no date yet ── */}
      {!isPast && <Pool tasks={pool} rowProps={rowProps} onCommit={commit} sprint={sprint} defaultOpen={!committed} />}

      <p className="text-muted-foreground text-[12.5px]">
        A task is in a sprint when its planned end date falls inside it, or when it was finished during it.
        Adding a task gives it the sprint&rsquo;s last working day as its end date.
      </p>
    </div>
  );
}

// ── the header's two measures ───────────────────────────────────────────────

/** The sprint's working days, week by week, with today marked. Reads as
 *  "how far in are we" before any number is read. */
function DayStrip({ sprint, today }: { sprint: Sprint; today: string }) {
  const weeks: string[][] = [];
  for (let d = sprint.start; d <= sprint.end; d = addDays(d, 1)) {
    const wd = new Date(`${d}T12:00`).getDay();
    if (wd === 0 || wd === 6) continue;
    if (wd === 1 || weeks.length === 0) weeks.push([]);
    weeks[weeks.length - 1].push(d);
  }
  const clock = sprintDay(sprint, today);
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between text-[13px]">
        <span className="font-semibold">
          {clock.day === 0 ? "Not started" : clock.day >= clock.of && today > sprint.due ? "All days used" : `Day ${clock.day} of ${clock.of}`}
        </span>
        <span className="text-muted-foreground tabular-nums">{Math.max(clock.of - clock.day, 0)} working days left</span>
      </div>
      <div className="flex gap-3">
        {weeks.map((days, wi) => (
          <div key={wi} className="flex-1">
            <div className="flex gap-1">
              {days.map((d) => {
                const isToday = d === today;
                const past = d < today;
                return (
                  <div key={d} className="flex-1" title={new Date(`${d}T12:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" })}>
                    <div
                      className={cn(
                        "h-2 rounded-full transition-colors",
                        isToday ? "bg-foreground" : past ? "bg-[var(--ink-ghost)]" : "bg-[var(--line-strong)]/60",
                      )}
                    />
                    <div className={cn("mt-1.5 text-center font-mono text-[10.5px]", isToday ? "text-foreground font-semibold" : "text-muted-foreground")}>
                      {WEEKDAY[new Date(`${d}T12:00`).getDay()]}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="text-muted-foreground mt-0.5 text-[11.5px]">Week {wi + 1}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Where the committed work stands, as one bar split by status. */
function StatusBar({ counts, total }: { counts: Record<string, number>; total: number }) {
  const parts = (["done", "inprogress", "backlog"] as const).map((s) => ({
    s, n: counts[s] ?? 0, color: s === "backlog" ? "var(--line-strong)" : statusVar(s),
  }));
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between text-[13px]">
        <span className="font-semibold tabular-nums">{counts.done ?? 0} of {total} done</span>
        <span className="text-muted-foreground flex gap-3">
          {parts.filter((p) => p.n > 0).map((p) => (
            <span key={p.s} className="inline-flex items-center gap-1.5 tabular-nums">
              <span className="size-2 rounded-full" style={{ background: p.color }} />{p.n} {STATUS_LABEL[p.s].toLowerCase()}
            </span>
          ))}
        </span>
      </div>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full">
        {parts.filter((p) => p.n > 0).map((p) => (
          <div key={p.s} className="h-full transition-[flex-grow] duration-500 ease-out" style={{ flexGrow: p.n, background: p.color }} />
        ))}
      </div>
    </div>
  );
}

// ── a person's lane ─────────────────────────────────────────────────────────

type LaneData = { key: string; name: string; color: string | null; tasks: Task[] };

function Lane({
  lane, rowProps, actions, planning,
}: {
  lane: LaneData; rowProps: RowProps; actions: (t: Task) => React.ReactNode; planning: boolean;
}) {
  const now = lane.tasks.filter((t) => t.status === "inprogress");
  const nextUp = lane.tasks.filter((t) => t.status === "backlog");
  const finished = lane.tasks.filter((t) => t.status === "done");
  return (
    <section className="min-w-0">
      <header className="flex items-center gap-3 border-b-2 border-foreground pb-3">
        <span
          className="flex size-9 shrink-0 items-center justify-center rounded-full text-[12.5px] font-bold"
          style={lane.color
            ? { background: `color-mix(in oklch, ${accentVar(lane.color)} 20%, var(--panel))`, color: `color-mix(in oklch, ${accentVar(lane.color)} 70%, var(--ink))` }
            : { background: "var(--paper-2)", color: "var(--ink-soft)" }}
        >
          {lane.key === UNASSIGNED ? "?" : initials(lane.name)}
        </span>
        <h3 className="min-w-0 flex-1 truncate text-[17px] font-semibold tracking-tight">{lane.name}</h3>
        <span className="text-muted-foreground shrink-0 font-mono text-[12.5px] tabular-nums">
          {finished.length}/{lane.tasks.length}
        </span>
      </header>

      {lane.tasks.length === 0 ? (
        <p className="text-muted-foreground py-5 text-[13.5px]">
          {planning ? "Nothing planned yet. Add work from the list below." : "Nothing planned this sprint."}
        </p>
      ) : (
        <div className="space-y-5 pt-4">
          <Group label="Working on" count={now.length}>
            {now.length === 0 ? (
              <p className="text-muted-foreground text-[13.5px]">Nothing in progress.</p>
            ) : (
              <div className="space-y-2">
                {now.map((t) => <NowCard key={t.id} task={t} {...rowProps} actions={actions(t)} />)}
              </div>
            )}
          </Group>
          {nextUp.length > 0 && (
            <Group label="Up next" count={nextUp.length}>
              <div className="divide-y">
                {nextUp.map((t) => <TaskRow key={t.id} task={t} {...rowProps} actions={actions(t)} />)}
              </div>
            </Group>
          )}
          {finished.length > 0 && (
            <Group label="Done" count={finished.length}>
              <div className="divide-y">
                {finished.map((t) => <TaskRow key={t.id} task={t} {...rowProps} quiet />)}
              </div>
            </Group>
          )}
        </div>
      )}
    </section>
  );
}

function Group({ label, count, children }: { label: string; count: number; children: React.ReactNode }) {
  return (
    <div>
      <h4 className="text-muted-foreground mb-2 flex items-center gap-2 text-[12.5px] font-semibold">
        {label}<span className="font-mono font-normal tabular-nums">{count}</span>
      </h4>
      {children}
    </div>
  );
}

// ── tasks ───────────────────────────────────────────────────────────────────

type RowProps = {
  catMap: Map<string, WorkingSet["categories"][number]>;
  sprint: Sprint;
  today: string;
  onEdit: (t: Task) => void;
  onAdvance: (t: Task) => void;
};

function StatusDot({ task: t, onAdvance, inverse }: { task: Task; onAdvance: (t: Task) => void; inverse?: boolean }) {
  const hue = statusVar(t.status);
  return (
    <button
      type="button"
      onClick={() => onAdvance(t)}
      title={`${STATUS_LABEL[t.status] ?? t.status}, click for ${STATUS_LABEL[NEXT_STATUS[t.status]]?.toLowerCase()}`}
      aria-label={`Status ${STATUS_LABEL[t.status] ?? t.status}. Change to ${STATUS_LABEL[NEXT_STATUS[t.status]]?.toLowerCase()}`}
      className={cn("mt-[3px] flex size-4 shrink-0 items-center justify-center rounded-full border-2 transition hover:scale-110", focusRing)}
      style={{
        borderColor: hue,
        background: t.status === "done" ? hue : t.status === "inprogress" ? `color-mix(in oklch, ${hue} ${inverse ? 70 : 35}%, transparent)` : "transparent",
      }}
    />
  );
}

/** Work in progress: the one thing on the board drawn in ink, so a glance
 *  across the lanes reads as "this is what each of us is doing". */
function NowCard({
  task: t, catMap, sprint, today, onEdit, onAdvance, actions,
}: RowProps & { task: Task; actions?: React.ReactNode }) {
  const cat = t.category ? catMap.get(t.category) : null;
  const late = !!t.end && t.end < today;
  const showDue = !!t.end && (t.end !== sprint.due || late);
  return (
    <div className="group bg-foreground text-background relative flex items-start gap-3 rounded-[var(--radius-md)] px-4 py-3.5 shadow-[0_6px_16px_-8px_color-mix(in_oklch,var(--ink)_45%,transparent)]">
      <StatusDot task={t} onAdvance={onAdvance} inverse />
      <button type="button" onClick={() => onEdit(t)} className={cn("min-w-0 flex-1 rounded-sm text-left", focusRing)}>
        <span className="block text-[15.5px] leading-snug font-semibold text-balance">
          {t.priority && <Star className="mr-1.5 -mt-0.5 inline size-3.5 fill-[var(--t-amber)] text-[var(--t-amber)]" aria-label="Priority" />}
          {t.title}
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-2.5 text-[12.5px] text-[color-mix(in_oklch,var(--background)_68%,var(--foreground))]">
          {cat && (
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-full" style={{ background: accentVar(cat.color) }} />{cat.label}
            </span>
          )}
          {showDue && <span className={cn("font-mono", late && "font-semibold text-[color-mix(in_oklch,var(--t-red)_70%,var(--background))]")}>due {fmtD(t.end)}</span>}
        </span>
      </button>
      {actions && <Actions inverse>{actions}</Actions>}
    </div>
  );
}

function TaskRow({
  task: t, catMap, sprint, today, onEdit, onAdvance, actions, showOwner, quiet,
}: RowProps & { task: Task; actions?: React.ReactNode; showOwner?: boolean; quiet?: boolean }) {
  const cat = t.category ? catMap.get(t.category) : null;
  const late = t.status !== "done" && !!t.end && t.end < today;
  // The due day only earns a place when it says something the sprint does
  // not: a date other than the sprint's own last day, or one already passed.
  const showDue = !!t.end && t.status !== "done" && (t.end !== sprint.due || late);
  const owner = assigneesOf(t)[0];
  return (
    <div className="group relative flex items-start gap-2.5 py-2.5">
      <StatusDot task={t} onAdvance={onAdvance} />
      <button type="button" onClick={() => onEdit(t)} className={cn("min-w-0 flex-1 rounded-sm text-left", focusRing)}>
        <span className={cn(
          "block leading-snug",
          quiet ? "text-muted-foreground text-[13.5px] line-through decoration-[var(--line-strong)]" : "text-[14px] font-medium",
        )}>
          {t.priority && !quiet && <Star className="mr-1 -mt-0.5 inline size-3.5 fill-[var(--t-amber)] text-[var(--t-amber)]" aria-label="Priority" />}
          {t.title}
        </span>
        {!quiet && (cat || showOwner || showDue) && (
          <span className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px]">
            {cat && (
              <span className="inline-flex items-center gap-1">
                <span className="size-1.5 rounded-full" style={{ background: accentVar(cat.color) }} />{cat.label}
              </span>
            )}
            {showOwner && <span>{owner ?? "Unassigned"}</span>}
            {showDue && <span className={cn("font-mono", late && "font-semibold text-[var(--t-red)]")}>due {fmtD(t.end)}</span>}
          </span>
        )}
      </button>
      {actions && <Actions>{actions}</Actions>}
    </div>
  );
}

/** Laid over the row rather than beside it, so the title keeps the full
 *  width while the actions are hidden. Inherits the row's colours, so the
 *  same buttons work on a light row and on an ink card. */
function Actions({ children, inverse }: { children: React.ReactNode; inverse?: boolean }) {
  return (
    <div className={cn(
      "absolute top-1.5 right-1.5 flex items-center gap-0.5 rounded-[var(--radius-sm)] opacity-0 transition group-hover:opacity-100 focus-within:opacity-100",
      inverse ? "bg-foreground" : "bg-[var(--panel)] shadow-sm",
    )}>
      {children}
    </div>
  );
}

function RowAction({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={cn(
        "flex size-7 items-center justify-center rounded-[var(--radius-sm)] opacity-70 transition hover:bg-[color-mix(in_oklch,currentColor_12%,transparent)] hover:opacity-100",
        focusRing,
      )}
    >
      {children}
    </button>
  );
}

// ── around the sprint ───────────────────────────────────────────────────────

function Overdue({
  tasks, rowProps, onCommit, onRelease, sprint,
}: {
  tasks: Task[]; rowProps: RowProps; onCommit: (t: Task) => void; onRelease: (t: Task) => void; sprint: Sprint;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="border-y">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={cn("flex w-full items-center gap-2.5 py-3 text-left", focusRing)}
      >
        <AlertTriangle className="size-4 shrink-0 text-[var(--t-red)]" />
        <span className="flex-1 text-[14px]">
          <strong className="font-semibold">{tasks.length} {tasks.length === 1 ? "task was" : "tasks were"} due before this sprint</strong>
          <span className="text-muted-foreground"> and {tasks.length === 1 ? "is" : "are"} still open. Bring each into the sprint, or take its date off.</span>
        </span>
        <ChevronDown className={cn("text-muted-foreground size-4 shrink-0 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="grid gap-x-8 pb-3 md:grid-cols-2">
          {tasks.map((t) => (
            <div key={t.id} className="border-t">
              <TaskRow
                task={t} {...rowProps} showOwner
                actions={
                  <>
                    <RowAction label={`Bring into sprint ${sprint.number}`} onClick={() => onCommit(t)}><Plus className="size-3.5" /></RowAction>
                    <RowAction label="Take the date off (back to not planned)" onClick={() => onRelease(t)}><X className="size-3.5" /></RowAction>
                  </>
                }
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Pool({
  tasks, rowProps, onCommit, sprint, defaultOpen,
}: {
  tasks: Task[]; rowProps: RowProps; onCommit: (t: Task) => void; sprint: Sprint; defaultOpen: boolean;
}) {
  // Open while the sprint is being planned; once work is committed the list
  // steps back so the sprint itself is what the page shows.
  const [open, setOpen] = useState(defaultOpen);
  const [showAll, setShowAll] = useState(false);
  const LIMIT = 12;
  const shown = showAll ? tasks : tasks.slice(0, LIMIT);
  return (
    <section className={cn(!defaultOpen && "rounded-[var(--radius-lg)] bg-[var(--paper-2)] px-5")}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={cn("flex w-full flex-wrap items-baseline gap-x-3 gap-y-0.5 py-4 text-left", focusRing)}
      >
        <h3 className="font-serif-display shrink-0 text-[19px] font-medium tracking-tight">
          {defaultOpen ? "Not planned yet" : "Plan more work"}
        </h3>
        <span className="text-muted-foreground flex-1 text-[13px]">
          {tasks.length} open {tasks.length === 1 ? "task has" : "tasks have"} no end date. Priority first.
        </span>
        <ChevronDown className={cn("text-muted-foreground size-4 shrink-0 self-center transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="pb-4">
          {tasks.length === 0 ? (
            <p className="text-muted-foreground py-3 text-[13px]">Every open task has a date.</p>
          ) : (
            <div className="grid gap-x-8 md:grid-cols-2">
              {shown.map((t) => (
                <div key={t.id} className="border-t">
                  <TaskRow
                    task={t} {...rowProps} showOwner
                    actions={<RowAction label={`Add to sprint ${sprint.number}`} onClick={() => onCommit(t)}><Plus className="size-3.5" /></RowAction>}
                  />
                </div>
              ))}
            </div>
          )}
          {tasks.length > LIMIT && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className={cn("text-muted-foreground hover:text-foreground mt-2 rounded-sm text-[13px] font-semibold underline decoration-[var(--line-strong)] underline-offset-2", focusRing)}
            >
              {showAll ? "Show fewer" : `Show all ${tasks.length}`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function CalendarPopover({ ws, projectId, cal }: { ws: WorkingSet; projectId: string; cal: SprintCalendar }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function h(e: MouseEvent) { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  return (
    <div className="relative" ref={ref}>
      <Button variant="ghost" size="sm" onClick={() => setOpen((v) => !v)} aria-label="Sprint dates" title="Sprint dates">
        <Settings2 className="size-4" />
      </Button>
      {open && (
        <div className="bg-popover absolute right-0 z-[70] mt-1.5 w-80 rounded-[var(--radius-md)] border p-4 shadow-lg">
          <p className="text-muted-foreground text-[13px]">
            Changing the calendar moves every sprint. Tasks keep their dates, so they may land in a different sprint.
          </p>
          <CalendarForm ws={ws} projectId={projectId} initial={cal} submitLabel="Save" onDone={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
