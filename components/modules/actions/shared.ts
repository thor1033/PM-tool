import type { Task } from "@/lib/db/schema";

/** Filters shared across every Actions view (List · Kanban · Timeline ·
 *  Calendar) and persisted the same way the reference app does. */
export interface ActionsFilters {
  cat: string[];
  who: string[];
}

export type ActionsView = "list" | "sprint" | "kanban" | "timeline" | "calendar";

/** Superseded by GroupMode + SortMode in lib/grouping. Kept only so the old
 *  persisted value can be recognised and migrated on first load. */
export type LegacySortMode = "category" | "upcoming" | "status" | "owner";

export const VIEW_STORAGE_KEY = "teqneo.actions.mode";
export const SORT_STORAGE_KEY = "teqneo.actions.sort";
export const COLLAPSE_STORAGE_KEY_PREFIX = "teqneo.actions.expanded.";
/** Per-milestone fold state. Only deliberate choices are stored — a reached
 *  milestone folds by default without needing an entry of its own. */
export const MS_FOLD_STORAGE_KEY_PREFIX = "teqneo.actions.msfold.";
export const OPEN_SUBS_STORAGE_KEY_PREFIX = "teqneo.actions.opensubs.";

/** A track group used by the List view, plus the two pinned synthetic groups
 *  (Communications / Change management) the reference app always shows last. */
export interface TrackGroup {
  key: string;
  label: string;
  color: string | null;
  tasks: Task[];
  synthetic?: boolean;
}
