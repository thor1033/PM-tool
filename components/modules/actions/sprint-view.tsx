"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Settings2, Star, MoreHorizontal, Check } from "lucide-react";
import { useUpdateEntity, useUpdateProject } from "@/lib/api/hooks";
import type { Task, WorkingSet } from "@/lib/types";
import { assigneesOf, initials, fmtD, statusVar, todayISO } from "@/lib/tasks";
import { peopleOf } from "@/lib/people";
import { accentVar } from "@/lib/colors";
import {
  sprintCalendar, withSprintCalendar, sprintByNumber, sprintNumberOf, sprintDay, mondayOf, addDays,
  boardFor, moveTo, giveTo, revertOf, type Sprint, type SprintCalendar, type Target,
} from "@/lib/sprints";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";

/* The sprint board keeps nothing of its own.
 *
 * Every open task is on it exactly once, placed by the dates it already
 * carries (see boardFor in lib/sprints.ts): on the left, work that is not in
 * a sprint; in the frame, this sprint, split by status; on the right, the
 * sprints after it. Dragging a card writes one of the task's own fields: its
 * end date, its status or its owner. Every move can be undone from the toast
 * it raises, and every card has a menu that does the same moves without a
 * mouse.
 *
 * People are a row across the top rather than a lane each, so the board reads
 * the same for two people or twenty: a person's chip shows their load,
 * clicking it picks out their cards everywhere, and dropping a card on it
 * gives them the task. */

const DRAG_TYPE = "application/x-teqneo-sprint-task";
const UNASSIGNED = "__unassigned";
const WEEKDAY = ["S", "M", "T", "W", "T", "F", "S"];
const focusRing = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** In this view black means in progress. The cards, the progress bar, its
 *  key, the column headers and the people chips all use these three colours,
 *  so the black cards explain themselves. Black is kept for that alone:
 *  today and a picked person are marked in the app's primary colour. */
const STATUS_COLOR: Record<string, string> = {
  backlog: "var(--line-strong)",
  inprogress: "var(--ink)",
  done: statusVar("done"),
};

const range = (s: Sprint) => `${fmtD(s.start)} – ${fmtD(s.due)}`;
const firstName = (name: string) => name.split(/\s+/)[0];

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

type Zone =
  | { key: string; kind: "move"; target: Target; hint: string }
  | { key: string; kind: "give"; name: string | null; hint: string };

function SprintBoard({
  ws, projectId, filtered, onEdit, cal,
}: {
  ws: WorkingSet; projectId: string; filtered: Task[]; onEdit: (t: Task) => void; cal: SprintCalendar;
}) {
  const update = useUpdateEntity(projectId, "tasks");
  const today = todayISO();
  const current = Math.max(1, sprintNumberOf(cal, today));
  const [n, setN] = useState(current);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);

  const sprint = sprintByNumber(cal, n);
  const isPast = sprint.end < today;
  const isFuture = sprint.start > today;
  const editable = !isPast;

  // Plain derivations over a few hundred tasks, recomputed each render:
  // cheaper than keeping memoised copies in step with the sprint in view.
  const board = boardFor(filtered, cal, n, today);
  const inThis = [...board.doing, ...board.todo, ...board.done];
  const dragging = dragId ? ws.tasks.find((t) => t.id === dragId) ?? null : null;
  const people = peopleOf(ws);
  const colorOf = new Map(people.map((p) => [p.name, p.color]));

  // ── writes ──
  function apply(t: Task, patch: Record<string, unknown>, message: string) {
    const undo = revertOf(t, patch);
    update.mutate(
      { id: t.id, data: patch },
      {
        onError: (e) => toast.error((e as Error).message),
        onSuccess: () =>
          toast.success(message, {
            action: {
              label: "Undo",
              onClick: () => update.mutate({ id: t.id, data: undo }, { onError: (e) => toast.error((e as Error).message) }),
            },
          }),
      },
    );
  }
  function patchFor(t: Task, z: Zone) {
    return z.kind === "move" ? moveTo(t, z.target) : giveTo(t, z.name);
  }
  function messageFor(z: Zone, patch: Record<string, unknown>): string {
    if (z.kind === "give") return z.name ? `Given to ${z.name}` : "No owner now";
    switch (z.target.kind) {
      case "unplanned": return "Taken out of the sprint";
      case "todo": return patch.end ? `Planned in sprint ${z.target.sprint.number}` : "Moved to to do";
      case "doing": return patch.end ? `Started, in sprint ${z.target.sprint.number}` : "Started";
      case "done": return "Marked as done";
      case "later": return `Moved to sprint ${z.target.sprint.number}`;
    }
  }
  function run(t: Task, z: Zone) {
    const patch = patchFor(t, z);
    if (patch) apply(t, patch, messageFor(z, patch));
  }

  // ── where things can be dropped ──
  const zones = {
    unplanned: { key: "unplanned", kind: "move", target: { kind: "unplanned" }, hint: "Take it out of sprints" },
    todo: { key: "todo", kind: "move", target: { kind: "todo", sprint }, hint: "To do in this sprint" },
    doing: { key: "doing", kind: "move", target: { kind: "doing", sprint }, hint: "Start it" },
    done: { key: "done", kind: "move", target: { kind: "done", sprint }, hint: "Mark it done" },
  } satisfies Record<string, Zone>;
  const laterZone = (s: Sprint): Zone => ({ key: `later:${s.number}`, kind: "move", target: { kind: "later", sprint: s }, hint: `Plan in sprint ${s.number}` });
  const personZone = (name: string | null): Zone => ({
    key: `person:${name ?? UNASSIGNED}`, kind: "give", name, hint: name ? `Give to ${firstName(name)}` : "Remove the owner",
  });

  /** Whether dropping the card being dragged here would change anything. */
  const accepts = (z: Zone) => !!dragging && editable && !(isFuture && z.key === "done") && !!patchFor(dragging, z);

  const dropProps = (z: Zone) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!accepts(z) || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (over !== z.key) setOver(z.key);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === z.key ? null : o));
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const id = e.dataTransfer.getData(DRAG_TYPE) || dragId;
      setOver(null);
      setDragId(null);
      const t = ws.tasks.find((x) => x.id === id);
      if (t) run(t, z);
    },
  });

  const cardProps = (t: Task) => ({
    task: t,
    colorOf,
    sprint,
    today,
    onEdit,
    draggable: editable,
    isDragging: dragId === t.id,
    dimmed: focus !== null && (focus === UNASSIGNED ? assigneesOf(t).length > 0 : !assigneesOf(t).includes(focus)),
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData(DRAG_TYPE, t.id);
      e.dataTransfer.effectAllowed = "move";
      setDragId(t.id);
    },
    onDragEnd: () => { setDragId(null); setOver(null); },
    menu: editable ? (
      <MoveMenu
        items={[
          { label: "Not in a sprint", zone: zones.unplanned },
          { label: "To do", zone: zones.todo },
          { label: "In progress", zone: zones.doing },
          ...(isFuture ? [] : [{ label: "Done", zone: zones.done }]),
          ...board.later.slice(0, 2).map((l) => ({ label: `Sprint ${l.sprint.number}`, zone: laterZone(l.sprint) })),
        ].map((it) => ({ ...it, here: !patchFor(t, it.zone) }))}
        onPick={(z) => run(t, z)}
      />
    ) : null,
  });

  // ── people ──
  const chips = (() => {
    const names = new Set(people.map((p) => p.name));
    inThis.forEach((t) => assigneesOf(t).forEach((a) => names.add(a)));
    const list = [...names].map((name) => {
      const mine = inThis.filter((t) => assigneesOf(t).includes(name));
      return { key: name, name, color: colorOf.get(name) ?? null, known: colorOf.has(name), tasks: mine };
    });
    const nobody = inThis.filter((t) => assigneesOf(t).length === 0);
    if (nobody.length) list.push({ key: UNASSIGNED, name: "No owner", color: null, known: true, tasks: nobody });
    return list;
  })();

  return (
    <div className="space-y-5">
      <PeopleRow
        chips={chips} sprint={sprint} focus={focus} setFocus={setFocus}
        zoneFor={(key) => personZone(key === UNASSIGNED ? null : key)}
        over={over} accepts={accepts} dropProps={dropProps}
      />

      <div className="grid gap-5 min-[87.5rem]:grid-cols-[248px_minmax(0,1fr)_136px]">
        {/* ── the sprint, drawn as the box it is ── */}
        <section className="min-w-0 self-start rounded-[var(--radius-lg)] border-2 border-foreground bg-[var(--panel)] min-[87.5rem]:order-2">
          <SprintHeader
            sprint={sprint} today={today} isPast={isPast} isFuture={isFuture}
            n={n} current={current} setN={setN} counts={{ done: board.done.length, inprogress: board.doing.length, backlog: board.todo.length }}
            ws={ws} projectId={projectId} cal={cal}
          />
          <div className="grid border-t md:grid-cols-3 md:divide-x max-md:divide-y">
            <Column
              title="To do" color={STATUS_COLOR.backlog} count={board.todo.length} zone={zones.todo}
              over={over} accepts={accepts} dropProps={dropProps}
              empty={isPast ? "Nothing was left to do." : "Drag work here to plan it."}
            >
              {board.todo.map((t) => <Card key={t.id} tone="todo" {...cardProps(t)} />)}
            </Column>
            <Column
              title="In progress" color={STATUS_COLOR.inprogress} count={board.doing.length} zone={zones.doing} strong
              over={over} accepts={accepts} dropProps={dropProps}
              empty={isPast ? "Nothing was left in progress." : "Nothing in progress. Drag a task here when work begins."}
            >
              {board.doing.map((t) => <Card key={t.id} tone="doing" {...cardProps(t)} />)}
            </Column>
            <Column
              title="Done" color={STATUS_COLOR.done} count={board.done.length} zone={zones.done}
              over={over} accepts={accepts} dropProps={dropProps}
              empty={isFuture ? "Work is marked done in the sprint it finishes in." : "Finished work lands here."}
            >
              {board.done.map((t) => <Card key={t.id} tone="done" {...cardProps(t)} />)}
            </Column>
          </div>
        </section>

        {editable && (
          <>
            {/* ── before the sprint: work not committed anywhere ── */}
            <aside
              {...dropProps(zones.unplanned)}
              className={cn(
                "min-w-0 rounded-[var(--radius-lg)] p-3 transition-colors min-[87.5rem]:order-1 min-[87.5rem]:sticky min-[87.5rem]:top-20 min-[87.5rem]:self-start",
                over === "unplanned" ? "bg-primary/10" : "bg-[var(--paper-2)]",
              )}
            >
              <header className="px-1 pb-2">
                <h3 className="flex items-baseline justify-between text-[15px] font-semibold">
                  Not in a sprint
                  <span className="text-muted-foreground font-mono text-[12.5px] font-normal tabular-nums">{board.pastDue.length + board.noDate.length}</span>
                </h3>
                <p className="text-muted-foreground mt-0.5 text-[12.5px]">Drag into the sprint to plan it.</p>
              </header>
              <DropHint zone={zones.unplanned} over={over} accepts={accepts} />
              <div className="max-h-[30rem] space-y-4 overflow-y-auto pr-0.5 min-[87.5rem]:max-h-[calc(100dvh-13rem)]">
                {board.pastDue.length > 0 && (
                  <div>
                    <h4 className="mb-1.5 flex items-center gap-2 px-1 text-[12.5px] font-semibold text-[var(--t-red)]">
                      Past due<span className="font-mono font-normal tabular-nums">{board.pastDue.length}</span>
                    </h4>
                    <div className="grid gap-1.5 md:grid-cols-2 min-[87.5rem]:grid-cols-1">
                      {board.pastDue.map((t) => <Card key={t.id} tone="waiting" {...cardProps(t)} />)}
                    </div>
                  </div>
                )}
                <div>
                  <h4 className="text-muted-foreground mb-1.5 flex items-center gap-2 px-1 text-[12.5px] font-semibold">
                    No date<span className="font-mono font-normal tabular-nums">{board.noDate.length}</span>
                  </h4>
                  {board.noDate.length === 0 ? (
                    <p className="text-muted-foreground px-1 text-[13px]">Every open task has a date.</p>
                  ) : (
                    <div className="grid gap-1.5 md:grid-cols-2 min-[87.5rem]:grid-cols-1">
                      {board.noDate.map((t) => <Card key={t.id} tone="waiting" {...cardProps(t)} />)}
                    </div>
                  )}
                </div>
              </div>
            </aside>

            {/* ── after the sprint ── */}
            <aside className="min-w-0 min-[87.5rem]:order-3">
              <h3 className="mb-2 px-1 text-[15px] font-semibold">Later</h3>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4 min-[87.5rem]:grid-cols-1">
                {board.later.map((l) => {
                  const z = laterZone(l.sprint);
                  const hot = over === z.key;
                  return (
                    <button
                      key={l.sprint.number}
                      type="button"
                      {...dropProps(z)}
                      onClick={() => setN(l.sprint.number)}
                      title={`Open sprint ${l.sprint.number}`}
                      className={cn(
                        "rounded-[var(--radius-md)] border px-3 py-2.5 text-left transition",
                        hot ? "border-primary bg-primary/10" : accepts(z) ? "border-dashed border-[var(--line-strong)]" : "hover:bg-muted",
                        focusRing,
                      )}
                    >
                      <span className="block text-[13.5px] font-semibold">Sprint {l.sprint.number}</span>
                      <span className="text-muted-foreground block font-mono text-[11px]">{range(l.sprint)}</span>
                      <span className="mt-1.5 block text-[12.5px]">
                        {hot ? z.hint : l.tasks.length === 0 ? <span className="text-muted-foreground">Nothing yet</span> : `${l.tasks.length} ${l.tasks.length === 1 ? "task" : "tasks"}`}
                      </span>
                    </button>
                  );
                })}
              </div>
              {board.beyond > 0 && (
                <p className="text-muted-foreground mt-2 px-1 text-[12.5px]">{board.beyond} more planned further out.</p>
              )}
            </aside>
          </>
        )}
      </div>

      <p className="text-muted-foreground text-[12.5px] leading-relaxed">
        Drag a task into the sprint to plan it, across it as the work moves, or onto a later sprint.
        Drop it on a person to give it to them. Each move changes only the task&rsquo;s end date, status or owner.
      </p>
    </div>
  );
}

// ── people ──────────────────────────────────────────────────────────────────

type Chip = { key: string; name: string; color: string | null; known: boolean; tasks: Task[] };

function PeopleRow({
  chips, sprint, focus, setFocus, zoneFor, over, accepts, dropProps,
}: {
  chips: Chip[]; sprint: Sprint; focus: string | null; setFocus: (v: string | null) => void;
  zoneFor: (key: string) => Zone; over: string | null; accepts: (z: Zone) => boolean;
  dropProps: (z: Zone) => Record<string, (e: React.DragEvent) => void>;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-muted-foreground mr-1 text-[13px]">Sprint {sprint.number} by person</span>
      {chips.map((c) => {
        const z = zoneFor(c.key);
        const hot = over === z.key;
        const done = c.tasks.filter((t) => t.status === "done").length;
        const doing = c.tasks.filter((t) => t.status === "inprogress").length;
        const todo = c.tasks.length - done - doing;
        const on = focus === c.key;
        return (
          <button
            key={c.key}
            type="button"
            aria-pressed={on}
            {...dropProps(z)}
            onClick={() => setFocus(on ? null : c.key)}
            title={hot ? z.hint : `${c.name}: ${doing} in progress, ${todo} to do, ${done} done. Click to pick out their work.`}
            className={cn(
              "flex h-10 items-center gap-2 rounded-full border py-1 pr-3 pl-1 transition",
              on ? "bg-primary/10 border-primary text-primary" : "hover:bg-muted bg-[var(--panel)]",
              hot && "border-primary ring-primary/30 ring-4",
              !hot && accepts(z) && "border-dashed border-[var(--line-strong)]",
              !c.known && "border-dashed",
              focusRing,
            )}
          >
            <Avatar name={c.key === UNASSIGNED ? null : c.name} color={c.color} size={30} />
            <span className="text-[13.5px] font-semibold">{hot ? z.hint : c.key === UNASSIGNED ? c.name : firstName(c.name)}</span>
            {!hot && (
              <>
                <span className="flex h-1.5 w-12 gap-px overflow-hidden rounded-full bg-[var(--line-strong)]/50" aria-hidden>
                  {done > 0 && <span style={{ flexGrow: done, background: STATUS_COLOR.done }} />}
                  {doing > 0 && <span style={{ flexGrow: doing, background: STATUS_COLOR.inprogress }} />}
                  {todo > 0 && <span style={{ flexGrow: todo, background: STATUS_COLOR.backlog }} />}
                </span>
                <span className={cn("font-mono text-[12px] tabular-nums", on ? "text-primary" : "text-muted-foreground")}>{done}/{c.tasks.length}</span>
              </>
            )}
          </button>
        );
      })}
      {focus && (
        <button
          type="button"
          onClick={() => setFocus(null)}
          className={cn("text-muted-foreground hover:text-foreground ml-1 rounded-sm text-[13px] font-semibold underline decoration-[var(--line-strong)] underline-offset-2", focusRing)}
        >
          Show everyone
        </button>
      )}
    </div>
  );
}

function Avatar({ name, color, size = 20 }: { name: string | null; color: string | null; size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full font-bold"
      style={{
        width: size, height: size, fontSize: Math.round(size * 0.4),
        ...(color
          ? { background: `color-mix(in oklch, ${accentVar(color)} 22%, var(--panel))`, color: `color-mix(in oklch, ${accentVar(color)} 70%, var(--ink))` }
          : { background: "var(--paper-2)", color: "var(--ink-soft)" }),
      }}
      aria-hidden
    >
      {name ? initials(name) : "?"}
    </span>
  );
}

// ── the sprint's header ─────────────────────────────────────────────────────

function SprintHeader({
  sprint, today, isPast, isFuture, n, current, setN, counts, ws, projectId, cal,
}: {
  sprint: Sprint; today: string; isPast: boolean; isFuture: boolean; n: number; current: number;
  setN: (fn: (v: number) => number) => void; counts: Record<string, number>;
  ws: WorkingSet; projectId: string; cal: SprintCalendar;
}) {
  const total = counts.done + counts.inprogress + counts.backlog;
  return (
    <header className="space-y-5 p-5">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h2 className="font-serif-display text-[32px] leading-none font-medium tracking-tight">Sprint {sprint.number}</h2>
          <p className="text-muted-foreground mt-2 text-[14px]">
            <span className="font-mono tabular-nums">{range(sprint)}</span>
            <span className="mx-2 opacity-50">·</span>
            {isPast ? "Finished" : isFuture ? `Starts in ${Math.round((+new Date(sprint.start) - +new Date(today)) / 86_400_000)} days` : "Running now"}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {n !== current && <Button variant="ghost" size="sm" onClick={() => setN(() => current)}>This sprint</Button>}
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
        <StatusBar counts={counts} total={total} />
      </div>
    </header>
  );
}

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
          {clock.day === 0 ? "Not started" : today > sprint.due ? "All days used" : `Day ${clock.day} of ${clock.of}`}
        </span>
        <span className="text-muted-foreground tabular-nums">{Math.max(clock.of - clock.day, 0)} working days left</span>
      </div>
      <div className="flex gap-3">
        {weeks.map((days, wi) => (
          <div key={wi} className="flex-1">
            <div className="flex gap-1">
              {days.map((d) => {
                const isToday = d === today;
                return (
                  <div key={d} className="flex-1" title={new Date(`${d}T12:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" })}>
                    <div className={cn("h-2 rounded-full", isToday ? "bg-primary" : d < today ? "bg-[var(--ink-ghost)]" : "bg-[var(--line-strong)]/60")} />
                    <div className={cn("mt-1.5 text-center font-mono text-[10.5px]", isToday ? "text-primary font-semibold" : "text-muted-foreground")}>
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

/** Where the sprint's work stands, as one bar split by status. */
function StatusBar({ counts, total }: { counts: Record<string, number>; total: number }) {
  const parts = ([
    ["done", "done"], ["inprogress", "in progress"], ["backlog", "to do"],
  ] as const).map(([s, label]) => ({ s, label, n: counts[s] ?? 0, color: STATUS_COLOR[s] }));
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-3 text-[13px]">
        <span className="font-semibold tabular-nums">{counts.done ?? 0} of {total} done</span>
        <span className="text-muted-foreground flex flex-wrap justify-end gap-x-3">
          {parts.filter((p) => p.n > 0).map((p) => (
            <span key={p.s} className="inline-flex items-center gap-1.5 tabular-nums">
              <span className="size-2 rounded-full" style={{ background: p.color }} />{p.n} {p.label}
            </span>
          ))}
        </span>
      </div>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-[var(--line-strong)]/40">
        {parts.filter((p) => p.n > 0).map((p) => (
          <div key={p.s} className="h-full transition-[flex-grow] duration-500 ease-out" style={{ flexGrow: p.n, background: p.color }} />
        ))}
      </div>
    </div>
  );
}

// ── columns and cards ───────────────────────────────────────────────────────

function Column({
  title, color, count, zone, strong, over, accepts, dropProps, empty, children,
}: {
  title: string; color: string; count: number; zone: Zone; strong?: boolean; over: string | null;
  accepts: (z: Zone) => boolean; dropProps: (z: Zone) => Record<string, (e: React.DragEvent) => void>;
  empty: string; children: React.ReactNode;
}) {
  return (
    <div {...dropProps(zone)} className={cn("flex min-h-[120px] min-w-0 flex-col p-3 transition-colors md:min-h-[220px]", over === zone.key && "bg-primary/5")}>
      <h3 className={cn("mb-2.5 flex items-center gap-2 px-1 text-[13.5px]", strong ? "font-bold" : "text-muted-foreground font-semibold")}>
        {/* The same dot as the progress bar's key, so the column, the bar
            and the cards in it read as one colour. */}
        <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
        {title}<span className="text-muted-foreground font-mono text-[12px] font-normal tabular-nums">{count}</span>
      </h3>
      <div className="flex flex-1 flex-col gap-2">
        {children}
        {count === 0 && !accepts(zone) && <p className="text-muted-foreground px-1 py-2 text-[13px]">{empty}</p>}
        <DropHint zone={zone} over={over} accepts={accepts} />
      </div>
    </div>
  );
}

/** Says what a drop will do before it happens, only while it would do something. */
function DropHint({ zone, over, accepts }: { zone: Zone; over: string | null; accepts: (z: Zone) => boolean }) {
  if (!accepts(zone)) return null;
  const hot = over === zone.key;
  return (
    <div
      className={cn(
        "mb-2 rounded-[var(--radius-md)] border-[1.5px] border-dashed px-3 py-3 text-center text-[13px] font-semibold transition-colors",
        hot ? "border-primary text-primary bg-[var(--panel)]" : "text-muted-foreground border-[var(--line-strong)]",
      )}
    >
      {zone.hint}
    </div>
  );
}

type CardTone = "todo" | "doing" | "done" | "waiting";

function Card({
  task: t, tone, colorOf, sprint, today, onEdit, draggable, isDragging, dimmed, onDragStart, onDragEnd, menu,
}: {
  task: Task; tone: CardTone; colorOf: Map<string, string>;
  sprint: Sprint; today: string; onEdit: (t: Task) => void; draggable: boolean; isDragging: boolean; dimmed: boolean;
  onDragStart: (e: React.DragEvent) => void; onDragEnd: () => void; menu: React.ReactNode;
}) {
  const ink = tone === "doing";
  const late = t.status !== "done" && !!t.end && t.end < today;
  // A due day earns its place only when it says something the column does
  // not: a date other than the sprint's own last day, or one already passed.
  const showDue = t.status !== "done" && !!t.end && (t.end !== sprint.due || late);
  const who = assigneesOf(t);

  return (
    <div
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={cn(
        "group relative rounded-[var(--radius-md)] transition",
        ink && "bg-foreground text-background px-3.5 py-3 shadow-[0_6px_16px_-8px_color-mix(in_oklch,var(--ink)_45%,transparent)]",
        (tone === "todo" || tone === "waiting") && "border bg-[var(--panel)] px-3 py-2.5 hover:shadow-sm",
        tone === "done" && "px-1.5 py-1.5",
        draggable && "cursor-grab active:cursor-grabbing",
        isDragging && "opacity-40",
        dimmed && !isDragging && "opacity-25",
      )}
    >
      <div className="flex items-start gap-2">
        {tone === "done" && <Check className="mt-0.5 size-4 shrink-0" style={{ color: STATUS_COLOR.done }} aria-label="Done" />}
        <button
          type="button"
          onClick={() => onEdit(t)}
          className={cn(
            "min-w-0 flex-1 rounded-sm pr-6 text-left leading-snug after:absolute after:inset-0 after:content-['']",
            ink ? "text-[15px] font-semibold" : tone === "done" ? "text-muted-foreground text-[13.5px]" : tone === "waiting" ? "text-[13.5px] font-medium" : "text-[14px] font-medium",
            focusRing,
          )}
        >
          {t.priority && tone !== "done" && <Star className="mr-1 -mt-0.5 inline size-3.5 fill-[var(--t-amber)] text-[var(--t-amber)]" aria-label="Priority" />}
          {t.title}
        </button>
      </div>

      {tone !== "done" && (
        <div className={cn(
          "mt-2 flex items-center gap-2 text-[12px]",
          ink ? "text-[color-mix(in_oklch,var(--background)_68%,var(--foreground))]" : "text-muted-foreground",
        )}>
          {/* Work under way says so in words, on the black card and in the
              list on the left alike, so black is never left to explain
              itself. */}
          {t.status === "inprogress" && (
            <span className={cn("inline-flex shrink-0 items-center gap-1.5 font-semibold", ink ? "text-background" : "text-foreground")}>
              <span className={cn("size-1.5 rounded-full", ink ? "bg-background" : "bg-foreground")} aria-hidden />
              In progress
            </span>
          )}
          {showDue && (
            <span className={cn("shrink-0 font-mono", late && (ink ? "font-semibold text-[color-mix(in_oklch,var(--t-red)_70%,var(--background))]" : "font-semibold text-[var(--t-red)]"))}>
              {late ? "was due" : "due"} {fmtD(t.end)}
            </span>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            {who.length === 0 ? (
              <span className="italic opacity-80">No owner</span>
            ) : (
              <>
                <span className="flex -space-x-1">
                  {who.slice(0, 3).map((name) => <Avatar key={name} name={name} color={colorOf.get(name) ?? null} />)}
                </span>
                {/* The narrow list on the left has room for faces, not names. */}
                {tone !== "waiting" && (
                  <span className="max-w-[7rem] truncate">{who.length === 1 ? firstName(who[0]) : `${who.length} people`}</span>
                )}
              </>
            )}
          </span>
        </div>
      )}

      {menu && (
        <div className={cn(
          "absolute top-1.5 right-1.5 z-10 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100",
        )}>
          {menu}
        </div>
      )}
    </div>
  );
}

/** The same moves as dragging, for a keyboard or a touch screen. */
function MoveMenu({ items, onPick }: { items: { label: string; zone: Zone; here: boolean }[]; onPick: (z: Zone) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          aria-label="Move to"
          className={cn("flex size-6 items-center justify-center rounded-[var(--radius-sm)] opacity-70 transition hover:bg-[color-mix(in_oklch,currentColor_14%,transparent)] hover:opacity-100", focusRing)}
        >
          <MoreHorizontal className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuLabel>Move to</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.map((it) => (
          <DropdownMenuItem key={it.zone.key} disabled={it.here} onSelect={() => onPick(it.zone)}>
            {it.label}
            {it.here && <span className="text-muted-foreground ml-auto text-[12px]">Here</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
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
