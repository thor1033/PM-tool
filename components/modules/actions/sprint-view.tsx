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
  sprintCalendar, withSprintCalendar, sprintByNumber, sprintNumberOf, sprintDay, mondayOf,
  inSprint, overdueBefore, unplanned, type Sprint, type SprintCalendar,
} from "@/lib/sprints";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/* The sprint view keeps nothing of its own. Every task on it is read from the
 * plan, and every action on it writes one of the task's existing fields:
 * committing work sets its planned end date, moving it on sets a later one,
 * and the status dot is the task's status. See lib/sprints.ts for the rules. */

const STATUS_ORDER: Record<string, number> = { inprogress: 0, backlog: 1, done: 2 };
const NEXT_STATUS: Record<string, string> = { backlog: "inprogress", inprogress: "done", done: "backlog" };
const STATUS_LABEL: Record<string, string> = { backlog: "To do", inprogress: "In progress", done: "Done" };
const UNASSIGNED = "__unassigned";

const range = (s: Sprint) => `${fmtD(s.start)} – ${fmtD(s.due)}`;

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
      <p className="eyebrow mb-2">Sprints</p>
      <h2 className="font-serif-display text-[24px] font-medium tracking-tight">Set the sprint calendar</h2>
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
          <span className="eyebrow block">Sprint 1 starts</span>
          <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="space-y-1.5">
          <span className="eyebrow block">Length</span>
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
  const clock = sprintDay(sprint, today);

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

  const done = inThis.filter((t) => t.status === "done").length;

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

  return (
    <div className="space-y-6">
      {/* ── which sprint, and where we are in it ── */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setN((v) => Math.max(1, v - 1))} disabled={n <= 1} aria-label="Previous sprint">
            <ChevronLeft className="size-4" />
          </Button>
          <div className="min-w-[200px] text-center">
            <div className="font-serif-display text-[20px] leading-tight font-medium tracking-tight">Sprint {sprint.number}</div>
            <div className="text-muted-foreground font-mono text-[12px]">{range(sprint)}</div>
          </div>
          <Button variant="outline" size="sm" onClick={() => setN((v) => v + 1)} aria-label="Next sprint">
            <ChevronRight className="size-4" />
          </Button>
          {n !== current && (
            <Button variant="ghost" size="sm" onClick={() => setN(current)}>This sprint</Button>
          )}
        </div>

        <div className="flex min-w-[240px] flex-1 items-center gap-4">
          <span className={cn(
            "rounded-full px-2.5 py-1 text-[11.5px] font-semibold",
            isCurrent ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
          )}>
            {isCurrent ? `Day ${clock.day} of ${clock.of} · week ${clock.week}` : isPast ? "Finished" : "Upcoming"}
          </span>
          <div className="flex min-w-[140px] flex-1 items-center gap-2.5">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--paper-2)]">
              <div className="h-full rounded-full bg-[var(--hue-done)] transition-all" style={{ width: `${inThis.length ? (done / inThis.length) * 100 : 0}%` }} />
            </div>
            <span className="text-muted-foreground shrink-0 font-mono text-[12.5px]">{done}/{inThis.length} done</span>
          </div>
        </div>

        <CalendarPopover ws={ws} projectId={projectId} cal={cal} />
      </div>

      {/* ── committed earlier, still open ── */}
      {overdue.length > 0 && (
        <Overdue tasks={overdue} rowProps={rowProps} onCommit={commit} onRelease={release} sprint={sprint} />
      )}

      {/* ── one lane per person ── */}
      <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))" }}>
        {lanes.map((lane) => {
          const counts = { inprogress: 0, backlog: 0, done: 0 } as Record<string, number>;
          lane.tasks.forEach((t) => { counts[t.status] = (counts[t.status] ?? 0) + 1; });
          return (
            <section key={lane.key} className="flex flex-col rounded-[var(--radius-lg)] border bg-[var(--paper-2)] p-3">
              <header className="flex items-center gap-2.5 px-1.5 pt-1 pb-3">
                <span
                  className="flex size-8 shrink-0 items-center justify-center rounded-full text-[12px] font-bold"
                  style={lane.color
                    ? { background: `color-mix(in oklch, ${accentVar(lane.color)} 20%, var(--panel))`, color: `color-mix(in oklch, ${accentVar(lane.color)} 70%, var(--ink))` }
                    : { background: "var(--panel)", color: "var(--ink-soft)" }}
                >
                  {lane.key === UNASSIGNED ? "?" : initials(lane.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-[15px] font-semibold">{lane.name}</h3>
                  <p className="text-muted-foreground text-[12px]">
                    {lane.tasks.length === 0
                      ? "Nothing planned"
                      : (["inprogress", "backlog", "done"] as const).filter((s) => counts[s]).map((s) => `${counts[s]} ${STATUS_LABEL[s].toLowerCase()}`).join(" · ")}
                  </p>
                </div>
              </header>
              <div className="flex flex-1 flex-col gap-1.5">
                {lane.tasks.map((t) => (
                  <TaskRow
                    key={t.id} task={t} {...rowProps}
                    actions={t.status !== "done" && !isPast && (
                      <>
                        <RowAction label={`Move to sprint ${next.number}`} onClick={() => moveOn(t)}><ArrowRight className="size-3.5" /></RowAction>
                        <RowAction label="Take out of the sprint (clears the end date)" onClick={() => release(t)}><X className="size-3.5" /></RowAction>
                      </>
                    )}
                  />
                ))}
                {lane.tasks.length === 0 && (
                  <p className="text-muted-foreground rounded-[var(--radius-md)] border border-dashed px-3 py-6 text-center text-[13px]">
                    {isPast ? "Nothing was planned or finished." : "Add work from the list below."}
                  </p>
                )}
              </div>
            </section>
          );
        })}
      </div>

      {/* ── open work with no date yet ── */}
      {!isPast && <Pool tasks={pool} rowProps={rowProps} onCommit={commit} sprint={sprint} />}

      <p className="text-muted-foreground text-[12.5px]">
        A task is in a sprint when its planned end date falls inside it, or when it was finished during it.
        Adding a task gives it the sprint&rsquo;s last working day as its end date.
      </p>
    </div>
  );
}

// ── pieces ──────────────────────────────────────────────────────────────────

type RowProps = {
  catMap: Map<string, WorkingSet["categories"][number]>;
  sprint: Sprint;
  today: string;
  onEdit: (t: Task) => void;
  onAdvance: (t: Task) => void;
};

function TaskRow({
  task: t, catMap, sprint, today, onEdit, onAdvance, actions, showOwner,
}: RowProps & { task: Task; actions?: React.ReactNode; showOwner?: boolean }) {
  const cat = t.category ? catMap.get(t.category) : null;
  const late = t.status !== "done" && !!t.end && t.end < today;
  // The due day only earns a place when it says something the sprint does
  // not: a date other than the sprint's own last day, or one already passed.
  const showDue = !!t.end && t.status !== "done" && (t.end !== sprint.due || late);
  const owner = assigneesOf(t)[0];
  return (
    <div
      className="group relative flex items-start gap-2.5 rounded-[var(--radius-md)] border bg-[var(--panel)] px-3 py-2.5 transition hover:shadow-sm"
      style={late ? { boxShadow: "inset 3px 0 0 0 var(--t-red)" } : undefined}
    >
      <button
        type="button"
        onClick={() => onAdvance(t)}
        title={`${STATUS_LABEL[t.status] ?? t.status}, click for ${STATUS_LABEL[NEXT_STATUS[t.status]]?.toLowerCase()}`}
        className="mt-[3px] flex size-4 shrink-0 items-center justify-center rounded-full border-2 transition hover:scale-110"
        style={{
          borderColor: statusVar(t.status),
          background: t.status === "done" ? statusVar(t.status) : t.status === "inprogress" ? `color-mix(in oklch, ${statusVar(t.status)} 35%, transparent)` : "transparent",
        }}
      />
      <button type="button" onClick={() => onEdit(t)} className="min-w-0 flex-1 text-left">
        <span className={cn("block text-[14px] leading-snug font-medium", t.status === "done" && "text-muted-foreground line-through decoration-[var(--line-strong)]")}>
          {t.priority && <Star className="mr-1 -mt-0.5 inline size-3.5 fill-[var(--t-amber)] text-[var(--t-amber)]" aria-label="Priority" />}
          {t.title}
        </span>
        <span className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px]">
          {cat && (
            <span className="inline-flex items-center gap-1">
              <span className="size-1.5 rounded-full" style={{ background: accentVar(cat.color) }} />{cat.label}
            </span>
          )}
          {showOwner && <span>{owner ?? "Unassigned"}</span>}
          {showDue && <span className={cn("font-mono", late && "text-[var(--t-red)]")}>due {fmtD(t.end)}</span>}
        </span>
      </button>
      {/* Laid over the row rather than beside it, so the title keeps the
          full width when the actions are hidden. */}
      {actions && (
        <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5 rounded-[var(--radius-sm)] bg-[var(--panel)] opacity-0 shadow-sm transition group-hover:opacity-100 focus-within:opacity-100">
          {actions}
        </div>
      )}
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
      className="text-muted-foreground hover:text-foreground hover:bg-muted flex size-7 items-center justify-center rounded-[var(--radius-sm)] transition"
    >
      {children}
    </button>
  );
}

function Overdue({
  tasks, rowProps, onCommit, onRelease, sprint,
}: {
  tasks: Task[]; rowProps: RowProps; onCommit: (t: Task) => void; onRelease: (t: Task) => void; sprint: Sprint;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-[var(--radius-lg)] border border-[color-mix(in_oklch,var(--t-red)_30%,var(--line))]">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2.5 px-4 py-3 text-left">
        <AlertTriangle className="size-4 shrink-0 text-[var(--t-red)]" />
        <span className="flex-1 text-[14px]">
          <strong>{tasks.length} {tasks.length === 1 ? "task was" : "tasks were"} due before this sprint</strong>
          <span className="text-muted-foreground"> and {tasks.length === 1 ? "is" : "are"} still open. Bring each into the sprint, or take its date off.</span>
        </span>
        <ChevronDown className={cn("text-muted-foreground size-4 shrink-0 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="grid gap-1.5 px-3 pb-3 md:grid-cols-2">
          {tasks.map((t) => (
            <TaskRow
              key={t.id} task={t} {...rowProps} showOwner
              actions={
                <>
                  <RowAction label={`Bring into sprint ${sprint.number}`} onClick={() => onCommit(t)}><Plus className="size-3.5" /></RowAction>
                  <RowAction label="Take the date off (back to not planned)" onClick={() => onRelease(t)}><X className="size-3.5" /></RowAction>
                </>
              }
            />
          ))}
        </div>
      )}
    </section>
  );
}

function Pool({
  tasks, rowProps, onCommit, sprint,
}: {
  tasks: Task[]; rowProps: RowProps; onCommit: (t: Task) => void; sprint: Sprint;
}) {
  const [showAll, setShowAll] = useState(false);
  const LIMIT = 12;
  const shown = showAll ? tasks : tasks.slice(0, LIMIT);
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h3 className="font-serif-display shrink-0 text-[19px] font-medium tracking-tight">Not planned yet</h3>
        <span className="text-muted-foreground text-[13px]">
          {tasks.length} open {tasks.length === 1 ? "task has" : "tasks have"} no end date. Priority first.
        </span>
      </div>
      {tasks.length === 0 ? (
        <p className="text-muted-foreground rounded-[var(--radius-md)] border border-dashed px-3 py-6 text-center text-[13px]">
          Every open task has a date.
        </p>
      ) : (
        <div className="grid gap-1.5 md:grid-cols-2">
          {shown.map((t) => (
            <TaskRow
              key={t.id} task={t} {...rowProps} showOwner
              actions={<RowAction label={`Add to sprint ${sprint.number}`} onClick={() => onCommit(t)}><Plus className="size-3.5" /></RowAction>}
            />
          ))}
        </div>
      )}
      {tasks.length > LIMIT && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="text-muted-foreground hover:text-foreground mt-2 text-[13px] font-semibold underline decoration-[var(--line-strong)] underline-offset-2"
        >
          {showAll ? "Show fewer" : `Show all ${tasks.length}`}
        </button>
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
      <Button variant="ghost" size="sm" onClick={() => setOpen((v) => !v)}>
        <Settings2 className="size-4" /> Sprint dates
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
