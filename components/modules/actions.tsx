"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Rows3, GitBranch, Calendar, KanbanSquare, Repeat2, SlidersHorizontal, ArrowUpDown, Layers, Search, X, Plus, EyeOff, ChevronDown, Check } from "lucide-react";
import { useProject } from "@/lib/api/hooks";
import { taskMatchesFilter, taskIdMap, NO_TRACK_ID, NONE_SELECTED } from "@/lib/tasks";
import { peopleOf, unknownAssignees } from "@/lib/people";
import { TrackModal } from "@/components/project/track-modal";
import type { Task, Milestone, Category, WorkingSet } from "@/lib/types";
import { accentVar } from "@/lib/colors";
import { cn } from "@/lib/utils";
import { ModuleHeader } from "@/components/project/ui";
import { CardModal } from "@/components/project/card-modal";
import { MilestoneModal } from "@/components/project/milestone-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ListView } from "@/components/modules/actions/list-view";
import { TimelineView, TimelineFilterPopover, TimelineSortPopover, TimelineLayersPopover, EMPTY_TIMELINE_FILTERS, ALL_TIMELINE_LAYERS, TIMELINE_LAYERS_KEY } from "@/components/modules/actions/timeline-view";
import type { TimelineFilters, TimelineSortMode, TimelineLayers } from "@/components/modules/actions/timeline-view";
import { CalendarView } from "@/components/modules/actions/calendar-view";
import { KanbanView } from "@/components/modules/actions/kanban-view";
import { SprintView } from "@/components/modules/actions/sprint-view";
import type { ActionsView, LegacySortMode } from "@/components/modules/actions/shared";
import { VIEW_STORAGE_KEY, SORT_STORAGE_KEY } from "@/components/modules/actions/shared";
import type { GroupMode, SortMode } from "@/lib/grouping";
import {
  GROUP_OPTIONS, SORT_OPTIONS, GROUP_STORAGE_KEY,
  SORT_STORAGE_KEY as SORT_BY_STORAGE_KEY,
} from "@/lib/grouping";

const STATUS_FILTERS = [
  { id: "backlog", label: "Backlog", var: "--hue-backlog" },
  { id: "inprogress", label: "In progress", var: "--hue-progress" },
  { id: "done", label: "Done", var: "--hue-done" },
];
/** Done work is hidden by default — it's the bulk of an old project and
 *  rarely what you're looking at. Shown as a real filter, not a hidden rule,
 *  so it's discoverable and reversible. */
const DEFAULT_STATUS_FILTER = ["backlog", "inprogress"];

const VIEWS: { id: ActionsView; label: string; icon: typeof Rows3 }[] = [
  { id: "list", label: "Task list", icon: Rows3 },
  { id: "sprint", label: "Sprint", icon: Repeat2 },
  { id: "kanban", label: "Kanban", icon: KanbanSquare },
  { id: "timeline", label: "Timeline", icon: GitBranch },
  { id: "calendar", label: "Calendar", icon: Calendar },
];

type View = ActionsView;

/** Multi-select track dropdown.
 *
 *  A row of chips grew unreadable as tracks were added and gave no sense of
 *  how many were on; a dropdown states the selection in its own label and
 *  keeps the popover a fixed size however many tracks exist.
 *
 *  Selection is stored as the explicit list of visible tracks. An empty list
 *  still means "show everything" everywhere else in the app, so "Select all"
 *  clears rather than enumerating — the two are the same view, and clearing
 *  keeps the badge honest about nothing being filtered.
 */
function TrackSelect({
  ws,
  fCat,
  setFCat,
}: {
  ws: Pick<WorkingSet, "categories">;
  fCat: string[];
  setFCat: (v: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function h(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  const options = [
    ...ws.categories.map((c) => ({ id: c.id, label: c.label, color: accentVar(c.color) })),
    // Tasks are allowed to have no track, so the filter has to be able to
    // select them.
    { id: NO_TRACK_ID, label: "No track", color: "var(--ink-ghost)" },
  ];
  const allIds = options.map((o) => o.id);
  const showingAll = fCat.length === 0;
  const hidingAll = fCat.length === 1 && fCat[0] === NONE_SELECTED;

  const toggle = (id: string) => {
    // Coming out of "hide all", the first tick is the only thing selected.
    const base = hidingAll ? [] : showingAll ? allIds : fCat;
    const next = base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
    // Everything ticked is the same view as nothing filtered; storing it as
    // empty keeps the filter badge from claiming a filter that hides nothing.
    if (next.length === allIds.length) setFCat([]);
    else if (next.length === 0) setFCat([NONE_SELECTED]);
    else setFCat(next);
  };

  const isOn = (id: string) => (hidingAll ? false : showingAll || fCat.includes(id));
  const onCount = hidingAll ? 0 : showingAll ? allIds.length : fCat.length;

  const label = showingAll
    ? "All tracks"
    : hidingAll
      ? "No tracks"
      : onCount === 1
        ? options.find((o) => o.id === fCat[0])?.label ?? "1 track"
        : `${onCount} tracks`;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] border px-3 py-2 text-[13px] font-medium transition",
          !showingAll && "border-primary text-primary",
          showingAll && "hover:bg-muted",
        )}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {onCount === 1 && !showingAll && !hidingAll && (
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ background: options.find((o) => o.id === fCat[0])?.color }}
            />
          )}
          <span className="truncate">{label}</span>
        </span>
        <ChevronDown className={cn("size-3.5 shrink-0 transition", open && "rotate-180")} />
      </button>

      {open && (
        <div className="bg-popover absolute left-0 right-0 z-[80] mt-1 rounded-[var(--radius-md)] border p-1.5 shadow-lg">
          {/* Select all / Hide all close the list: each is a complete
              decision. Individual ticks leave it open so several tracks can
              be set in one pass. */}
          <div className="mb-1 flex items-center gap-1 border-b px-1 pb-1.5">
            <button
              type="button"
              onClick={() => { setFCat([]); setOpen(false); }}
              className="hover:bg-muted flex-1 rounded-[var(--radius-sm)] px-2 py-1 text-[12px] font-semibold transition"
            >
              Select all
            </button>
            <button
              type="button"
              onClick={() => { setFCat([NONE_SELECTED]); setOpen(false); }}
              className="hover:bg-muted flex-1 rounded-[var(--radius-sm)] px-2 py-1 text-[12px] font-semibold transition"
            >
              Hide all
            </button>
          </div>
          <ul className="max-h-56 overflow-y-auto">
            {options.map((o) => (
              <li key={o.id}>
                <button
                  type="button"
                  onClick={() => toggle(o.id)}
                  className="hover:bg-muted flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[13px] transition"
                >
                  <span
                    className={cn(
                      "flex size-4 shrink-0 items-center justify-center rounded-[4px] border",
                      isOn(o.id) && "bg-foreground border-foreground",
                    )}
                  >
                    {isOn(o.id) && <Check className="text-background size-3" />}
                  </span>
                  <span className="size-2 shrink-0 rounded-full" style={{ background: o.color }} />
                  <span className="min-w-0 truncate">{o.label}</span>
                </button>
              </li>
            ))}
            {ws.categories.length === 0 && (
              <li className="text-muted-foreground px-2 py-1.5 text-[13px]">No tracks yet</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

// ── header Filter popover ───────────────────────────────────────────────────

function FilterPopover({
  ws, fCat, setFCat, fWho, setFWho, fStatus, setFStatus, fNoEnd, setFNoEnd, showStatus = true,
}: {
  ws: Pick<WorkingSet, "categories" | "stakeholders" | "tasks">;
  fCat: string[]; setFCat: (v: string[]) => void;
  fWho: string[]; setFWho: (v: string[]) => void;
  fStatus: string[]; setFStatus: (v: string[]) => void;
  /** Only tasks with no planned end date — the work nobody has put a date on yet. */
  fNoEnd: boolean; setFNoEnd: (v: boolean) => void;
  /** Hidden on Kanban, where status is the board's columns. */
  showStatus?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function h(e: MouseEvent) { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  // The badge reflects whether anything is actually being hidden, not whether
  // a setting differs from its default — hiding Done by default still hides
  // work, and that should be visible rather than silent.
  const statusHides = fStatus.length > 0 && fStatus.length < STATUS_FILTERS.length;
  const count = fCat.length + fWho.length + (showStatus && statusHides ? 1 : 0) + (fNoEnd ? 1 : 0);
  const toggleWho = (id: string) => setFWho(fWho.includes(id) ? fWho.filter((x) => x !== id) : [...fWho, id]);
  const toggleStatus = (id: string) =>
    setFStatus(fStatus.includes(id) ? fStatus.filter((x) => x !== id) : [...fStatus, id]);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "inline-flex h-10 items-center gap-2 rounded-[var(--radius-sm)] border px-4 text-[14.5px] font-semibold transition",
          count > 0 ? "bg-primary/10 border-primary text-primary" : "hover:bg-muted",
        )}
      >
        <SlidersHorizontal className="size-4" /> Filter{count > 0 ? ` · ${count}` : ""}
      </button>
      {open && (
        <div className="bg-popover absolute right-0 z-[70] mt-1.5 w-80 rounded-[var(--radius-md)] border p-4 shadow-lg">
          <div className="mb-2 flex items-center justify-between">
            <p className="eyebrow">Assigned to</p>
            {count > 0 && (
              <button onClick={() => { setFCat([]); setFWho([]); setFStatus(DEFAULT_STATUS_FILTER); setFNoEnd(false); }} className="text-muted-foreground hover:text-foreground text-[12px] font-medium">
                Clear
              </button>
            )}
          </div>
          <div className="mb-4 flex flex-wrap gap-2">
            {peopleOf(ws).map((person) => (
              <button
                key={person.id}
                onClick={() => toggleWho(person.name)}
                title={person.title || undefined}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition",
                  fWho.includes(person.name) ? "bg-foreground text-background border-foreground" : "hover:bg-muted",
                )}
              >
                <span className="bg-foreground/70 size-2 rounded-full" />{person.name}
              </button>
            ))}
            {/* Assignees are plain strings, so a task can name someone who was
                typed by hand or has since been removed. Without a chip for
                them that work is invisible to every per-person filter. */}
            {unknownAssignees(ws).map((name) => (
              <button
                key={`unknown-${name}`}
                onClick={() => toggleWho(name)}
                title="Not on the Stakeholders page"
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border border-dashed px-3 py-1.5 text-[13px] font-medium transition",
                  fWho.includes(name) ? "bg-foreground text-background border-foreground" : "hover:bg-muted",
                )}
              >
                <span className="size-2 rounded-full bg-[var(--t-amber)]" />{name}
              </button>
            ))}
            <button
              onClick={() => toggleWho("__unassigned")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition",
                fWho.includes("__unassigned") ? "bg-foreground text-background border-foreground" : "hover:bg-muted",
              )}
            >
              <span className="bg-ink-ghost size-2 rounded-full" />Unassigned
            </button>
            {peopleOf(ws).length === 0 && (
              <span className="text-muted-foreground text-sm">
                No people yet — add them on the Stakeholders page.
              </span>
            )}
          </div>
          {showStatus && <p className="eyebrow mb-2">Status</p>}
          {showStatus && <div className="mb-4 flex flex-wrap gap-2">
            {STATUS_FILTERS.map((st) => (
              <button
                key={st.id}
                onClick={() => toggleStatus(st.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition",
                  fStatus.includes(st.id) ? "bg-foreground text-background border-foreground" : "hover:bg-muted",
                )}
              >
                <span className="size-2 rounded-full" style={{ background: `var(${st.var})` }} />{st.label}
              </button>
            ))}
          </div>}
          <p className="eyebrow mb-2">End date</p>
          <div className="mb-4 flex flex-wrap gap-2">
            <button
              onClick={() => setFNoEnd(!fNoEnd)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition",
                fNoEnd ? "bg-foreground text-background border-foreground" : "hover:bg-muted",
              )}
            >
              <span className="bg-ink-ghost size-2 rounded-full" />No end date
            </button>
          </div>
          <p className="eyebrow mb-2">Track</p>
          <TrackSelect ws={ws} fCat={fCat} setFCat={setFCat} />
        </div>
      )}
    </div>
  );
}

// ── header Group by / Sort by dropdowns (List + Timeline) ───────────────────

/* Two controls rather than one. The old "Sort by" answered two questions at
 * once — "Track" bucketed rows under headings while "Upcoming deadlines"
 * reordered a flat list — so it could only ever express half the useful
 * combinations. "My tracks, but deadline-first inside each" had no way to be
 * said. Splitting them makes every pairing available. */

function PickerDropdown<T extends string>({
  icon, label, value, options, onChange, width = "w-44",
}: {
  icon: React.ReactNode;
  label: string;
  value: T;
  options: readonly { id: T; label: string }[];
  onChange: (v: T) => void;
  width?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function h(e: MouseEvent) { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-sm)] border px-4 text-[14.5px] font-semibold transition hover:bg-muted"
      >
        {icon}
        <span className="text-muted-foreground">{label}</span> {options.find((o) => o.id === value)?.label}
      </button>
      {open && (
        <div className={cn("bg-popover absolute right-0 z-[70] mt-1.5 rounded-[var(--radius-md)] border p-1.5 shadow-lg", width)}>
          {options.map((o) => (
            <button
              key={o.id}
              onClick={() => { onChange(o.id); setOpen(false); }}
              className={cn(
                "flex w-full items-center rounded-[var(--radius-sm)] px-3 py-2 text-left text-[14px] transition",
                value === o.id ? "bg-muted font-semibold" : "hover:bg-muted",
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}


// ── module ────────────────────────────────────────────────────────────────────

export function ActionsModule({ projectId }: { projectId: string }) {
  const { data: ws } = useProject(projectId);
  const [view, setView] = useState<View>("list");
  const [groupBy, setGroupBy] = useState<GroupMode>("track");
  const [sortBy, setSortBy] = useState<SortMode>("sequence");
  const [fCat, setFCat] = useState<string[]>([]);
  const [fWho, setFWho] = useState<string[]>([]);
  const [fStatus, setFStatus] = useState<string[]>(DEFAULT_STATUS_FILTER);
  const [fNoEnd, setFNoEnd] = useState(false);
  const [query, setQuery] = useState("");
  const [timelineFilters, setTimelineFilters] = useState<TimelineFilters>(EMPTY_TIMELINE_FILTERS);
  const [timelineSort, setTimelineSort] = useState<TimelineSortMode>("track");
  const [timelineLayers, setTimelineLayers] = useState<TimelineLayers>(() => {
    if (typeof window === "undefined") return ALL_TIMELINE_LAYERS;
    try {
      const raw = window.localStorage.getItem(TIMELINE_LAYERS_KEY);
      // Merged over the defaults so a stored value written before a new layer
      // existed still turns that layer on rather than leaving it undefined.
      return raw ? { ...ALL_TIMELINE_LAYERS, ...JSON.parse(raw) } : ALL_TIMELINE_LAYERS;
    } catch {
      return ALL_TIMELINE_LAYERS;
    }
  });
  function changeTimelineLayers(v: TimelineLayers) {
    setTimelineLayers(v);
    try { window.localStorage.setItem(TIMELINE_LAYERS_KEY, JSON.stringify(v)); } catch { /* best-effort */ }
  }
  const [taskDialog, setTaskDialog] = useState<{ open: boolean; task: Task | null; defaultCategoryId?: string | null; defaultStatus?: string; defaultMilestoneId?: string | null }>({ open: false, task: null });
  const [msDialog, setMsDialog] = useState<{ open: boolean; milestone: Milestone | null; defaultCategoryId?: string | null; defaultType?: "milestone" | "gate" }>({ open: false, milestone: null });
  const [trackModal, setTrackModal] = useState<{ open: boolean; track: Category | null }>({ open: false, track: null });

  // Restores the last-used view, grouping and ordering, and migrates anyone
  // still carrying the old combined "sort" value.
  useEffect(() => {
    try {
      const savedView = localStorage.getItem(VIEW_STORAGE_KEY) as View | null;
      if (savedView && VIEWS.some((v) => v.id === savedView)) setView(savedView);
      const savedGroup = localStorage.getItem(GROUP_STORAGE_KEY) as GroupMode | null;
      if (savedGroup && GROUP_OPTIONS.some((o) => o.id === savedGroup)) setGroupBy(savedGroup);
      const savedSort = localStorage.getItem(SORT_BY_STORAGE_KEY) as SortMode | null;
      if (savedSort && SORT_OPTIONS.some((o) => o.id === savedSort)) setSortBy(savedSort);

      // One-time migration off the old combined control. Each legacy mode was
      // a grouping and an ordering fused together; splitting it preserves what
      // the user was looking at rather than resetting them to the default.
      if (!savedGroup && !savedSort) {
        const legacy = localStorage.getItem(SORT_STORAGE_KEY) as LegacySortMode | null;
        const migrated: Partial<Record<LegacySortMode, [GroupMode, SortMode]>> = {
          category: ["track", "sequence"],
          upcoming: ["none", "deadline"],
          status: ["status", "sequence"],
          owner: ["owner", "sequence"],
        };
        const pair = legacy ? migrated[legacy] : undefined;
        if (pair) {
          setGroupBy(pair[0]);
          setSortBy(pair[1]);
          localStorage.setItem(GROUP_STORAGE_KEY, pair[0]);
          localStorage.setItem(SORT_BY_STORAGE_KEY, pair[1]);
        }
      }
    } catch {
      // ignore
    }
  }, []);
  function changeView(v: View) {
    setView(v);
    try { localStorage.setItem(VIEW_STORAGE_KEY, v); } catch { /* ignore */ }
  }
  function changeGroupBy(v: GroupMode) {
    setGroupBy(v);
    try { localStorage.setItem(GROUP_STORAGE_KEY, v); } catch { /* ignore */ }
  }
  function changeSortBy(v: SortMode) {
    setSortBy(v);
    try { localStorage.setItem(SORT_BY_STORAGE_KEY, v); } catch { /* ignore */ }
  }

  // Search matches the task's permanent ID (see taskIdMap), its title, or
  const tasks = useMemo(() => ws?.tasks ?? [], [ws]);
  const idMap = useMemo(() => taskIdMap(tasks), [tasks]);
  const q = query.trim().toLowerCase();
  const matchesQuery = useMemo(() => (t: Task) => {
    if (!q) return true;
    if (t.title.toLowerCase().includes(q)) return true;
    const id = idMap.get(t.id);
    if (id !== undefined && (String(id) === q || `#${id}` === q)) return true;
    return false;
  }, [q, idMap]);

  // Dependency lookups always resolve against the FULL task list — filtering
  // only changes what's rendered, never whether a block resolves correctly.
  // Track / owner / search, without the status filter. Kanban uses this: the
  // board's whole point is the status columns, so hiding Done there would
  // empty a column rather than reduce noise.
  const filteredNoStatus = useMemo(
    () => tasks.filter((t) => taskMatchesFilter(t, fCat, fWho) && matchesQuery(t) && (!fNoEnd || !t.end)),
    [tasks, fCat, fWho, fNoEnd, matchesQuery],
  );
  const filtered = useMemo(
    () => filteredNoStatus.filter((t) => fStatus.length === 0 || fStatus.includes(t.status)),
    [filteredNoStatus, fStatus],
  );

  // Counted against what the other filters already allow, so it reports the
  // work this one control is holding back rather than everything unshown.
  const hiddenByStatus = filteredNoStatus.length - filtered.length;

  // Deep link from elsewhere in the app: /actions?task=<id> opens that task's
  // editor here, in the list it actually lives in, rather than a detached
  // preview.
  //
  // This runs in an effect rather than during render: navigating and setting
  // dialog state are both side effects, and doing them inline triggered
  // React's "cannot update a component while rendering a different one".
  const searchParams = useSearchParams();
  const router = useRouter();
  const linkedTaskId = searchParams.get("task");
  useEffect(() => {
    if (!linkedTaskId || !ws) return;
    const target = ws.tasks.find((t) => t.id === linkedTaskId);
    if (target) {
      setTaskDialog({ open: true, task: target });
      // Keep the row visible even when the default filter hides done work.
      if (target.status === "done") setFStatus(STATUS_FILTERS.map((st) => st.id));
    } else {
      toast.error("That task no longer exists.");
    }
    // Clear the param so a refresh or a later close doesn't reopen it.
    router.replace(`/projects/${projectId}/actions`, { scroll: false });
  }, [linkedTaskId, ws, router, projectId]);

  // Same deep link for milestones, so the workspace strip can open the one
  // it is warning about rather than dropping the reader on the whole board.
  const linkedMilestoneId = searchParams.get("milestone");
  useEffect(() => {
    if (!linkedMilestoneId || !ws) return;
    const target = ws.milestones.find((m) => m.id === linkedMilestoneId);
    if (target) setMsDialog({ open: true, milestone: target });
    else toast.error("That milestone no longer exists.");
    router.replace(`/projects/${projectId}/actions`, { scroll: false });
  }, [linkedMilestoneId, ws, router, projectId]);

  if (!ws) return null;

  function openTask(
    t: Task | null,
    defaultCategoryId?: string | null,
    defaultMilestoneId?: string | null,
    defaultStatus?: string,
  ) {
    setTaskDialog({ open: true, task: t, defaultCategoryId, defaultMilestoneId, defaultStatus });
  }
  function openMilestone(m: Milestone | null, defaultCategoryId?: string | null, defaultType?: "milestone" | "gate") {
    setMsDialog({ open: true, milestone: m, defaultCategoryId, defaultType });
  }

  const showSortBy = view === "list";
  // The timeline and calendar used to be excluded here because they ignored
  // this filter entirely. Now that they honour it, the Status control is the
  // only way to hide finished work on a gantt — and on a project with a long
  // tail of completed tasks, that is the difference between a readable chart
  // and a wall of grey bars. The timeline keeps its own popover for the
  // things only it has: date range and per-track bands.
  const showGlobalFilter = true;
  const showSearch = view !== "timeline" && view !== "calendar";


  return (
    <div>
      <ModuleHeader eyebrow="Delivery" title="Tasks" />

      <div className="mb-5 flex gap-1 overflow-x-auto rounded-[var(--radius-sm)] border bg-[var(--paper-2)] p-1.5">
        {VIEWS.map((v) => {
          const Icon = v.icon;
          const active = view === v.id;
          return (
            <button
              key={v.id}
              onClick={() => changeView(v.id)}
              className={cn(
                "flex shrink-0 items-center gap-2 rounded-[6px] px-4 py-2 text-[13.5px] font-semibold whitespace-nowrap transition",
                active ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" /> {v.label}
            </button>
          );
        })}
      </div>

      {/* Above the views' own content — Timeline's grid uses z-40/z-50 for its
          sticky header and frozen label column, which would otherwise cover
          the dropdowns that open from this toolbar. */}
      <div className="relative z-[60] mt-2 mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {showSearch && (
            <div className="relative">
              <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name or ID…"
                className="h-10 w-56 pl-9"
              />
              {query && (
                <button
                  onClick={() => setQuery("")}
                  className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2.5 -translate-y-1/2"
                  aria-label="Clear search"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
          )}
          {showGlobalFilter && (
            <FilterPopover
              ws={ws} fCat={fCat} setFCat={setFCat} fWho={fWho} setFWho={setFWho}
              fStatus={fStatus} setFStatus={setFStatus}
              fNoEnd={fNoEnd} setFNoEnd={setFNoEnd}
              showStatus={view !== "kanban" && view !== "sprint"}
            />
          )}
          {showSortBy && (
            <>
              <PickerDropdown
                icon={<Layers className="size-4" />}
                label="Group by"
                value={groupBy}
                options={GROUP_OPTIONS}
                onChange={changeGroupBy}
              />
              <PickerDropdown
                icon={<ArrowUpDown className="size-4" />}
                label="Sort by"
                value={sortBy}
                options={SORT_OPTIONS}
                onChange={changeSortBy}
                width="w-48"
              />
            </>
          )}
          {/* What the filter is holding back, said in words.
          The badge on the Filter button ("Filter · 1") shows that something
          is hidden but not what, and on a project whose finished work is most
          of the plan that reads as "my tasks are gone". This names the number
          and puts the way back one click away. */}
      {hiddenByStatus > 0 && view !== "sprint" && (
        <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
          <EyeOff className="text-muted-foreground size-3.5 shrink-0" />
          <span className="text-muted-foreground">
            {hiddenByStatus} completed {hiddenByStatus === 1 ? "task is" : "tasks are"} hidden
          </span>
          <button
            type="button"
            onClick={() => setFStatus(STATUS_FILTERS.map((s) => s.id))}
            className="hover:text-foreground font-semibold underline decoration-[var(--line-strong)] underline-offset-2"
          >
            Show them
          </button>
        </div>
      )}

      {view === "timeline" && (
            <>
              <TimelineFilterPopover ws={ws} filters={timelineFilters} setFilters={setTimelineFilters} />
              <TimelineSortPopover
                sort={timelineSort} onChange={setTimelineSort}
              />
              <TimelineLayersPopover layers={timelineLayers} setLayers={changeTimelineLayers} />
            </>
          )}
        </div>

        {view === "list" && (
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Tasks, milestones and gates are added from the track they
                belong to; a track is the only thing with nowhere else to
                live. */}
            <Button onClick={() => setTrackModal({ open: true, track: null })}>
              <Plus className="size-4" /> New track
            </Button>
          </div>
        )}
      </div>

      {view === "list" && (
        <ListView
          ws={ws} projectId={projectId} filtered={filtered} groupBy={groupBy} sortBy={sortBy}
          filteredNoStatus={filteredNoStatus}
          fCat={fCat} setFCat={setFCat}
          onEdit={openTask} onEditMilestone={openMilestone}
          onEditTrack={(t) => setTrackModal({ open: true, track: t })}
        />
      )}
      {view === "timeline" && (
        <TimelineView
          ws={ws} projectId={projectId} filtered={filtered}
          filters={timelineFilters} sort={timelineSort} layers={timelineLayers}
          onEdit={openTask} onEditMilestone={(m) => openMilestone(m)}
        />
      )}
      {view === "calendar" && (
        <CalendarView ws={ws} projectId={projectId} filtered={filtered} onEdit={openTask} onEditMilestone={(m) => openMilestone(m)} />
      )}
      {view === "sprint" && (
        // Like Kanban, the sprint ignores the status filter: what got done in
        // a sprint is half of what it is for.
        <SprintView ws={ws} projectId={projectId} filtered={filteredNoStatus} onEdit={(t) => openTask(t)} />
      )}
      {view === "kanban" && (
        <KanbanView
          ws={ws} projectId={projectId} filtered={filteredNoStatus}
          onOpen={(t) => openTask(t)}
          onNew={(status) => openTask(null, undefined, status)}
        />
      )}

      {taskDialog.open && (
        <CardModal
          ws={ws} projectId={projectId} task={taskDialog.task}
          defaultCategoryId={taskDialog.defaultCategoryId} defaultStatus={taskDialog.defaultStatus}
          defaultMilestoneId={taskDialog.defaultMilestoneId}
          open={taskDialog.open} onOpenChange={(v) => setTaskDialog((d) => ({ ...d, open: v }))}
        />
      )}
      {msDialog.open && (
        <MilestoneModal
          ws={ws} projectId={projectId} milestone={msDialog.milestone}
          defaultCategoryId={msDialog.defaultCategoryId} defaultType={msDialog.defaultType}
          open={msDialog.open} onOpenChange={(v) => setMsDialog((d) => ({ ...d, open: v }))}
        />
      )}
      {trackModal.open && (
        <TrackModal
          projectId={projectId}
          track={trackModal.track}
          open={trackModal.open}
          onOpenChange={(v) => setTrackModal((d) => ({ ...d, open: v }))}
          onEditMilestone={(m, cat, type) => {
            // Close the track editor first: two stacked dialogs trap focus in
            // the wrong one and the milestone modal lands behind it.
            setTrackModal((d) => ({ ...d, open: false }));
            openMilestone(m, cat, type);
          }}
        />
      )}
    </div>
  );
}
