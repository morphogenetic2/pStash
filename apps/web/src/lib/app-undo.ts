/**
 * Text fields where Cmd/Ctrl+Z (and redo) should run the workbench's undo instead
 * of the field's own text undo. Search and filter boxes opt in: undoing the last
 * few typed search letters is never what the user means, while undoing their
 * last edit to the construct is.
 *
 * Mark such a field (or a wrapper around it) with `data-app-undo`.
 * `<input type="search">` and `role="searchbox"` count without the marker.
 */
export const APP_UNDO_ATTR = "data-app-undo";

interface ElementLike {
  closest?: (selector: string) => unknown;
  getAttribute?: (name: string) => string | null;
  tagName?: string;
  type?: string;
}

export function prefersAppUndo(target: unknown): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as ElementLike;
  if (typeof el.closest === "function" && el.closest(`[${APP_UNDO_ATTR}]`)) return true;
  if (el.getAttribute?.("role") === "searchbox") return true;
  return el.tagName?.toUpperCase() === "INPUT" && el.type?.toLowerCase() === "search";
}
