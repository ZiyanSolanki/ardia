import type { ConsentToken } from "./choice";
import { consentOrNow, countFor } from "./countFor";

let moves = 0;
let moved = 0;
let slowestSyncMs = 0;
let folderLooksRestored = 0;

export function noteBookmarksMoved(count: number) {
  moves++;
  moved += count;
}

export function noteBookmarkSyncDiff(ms: number) {
  if (ms > slowestSyncMs) slowestSyncMs = ms;
}

export function noteFolderLooksRestored(count: number, consent?: ConsentToken | null) {
  if (count) countFor(consentOrNow(consent), () => void (folderLooksRestored += count));
}

export function takeBookmarkMoveCounts() {
  const taken = { bookmark_moves: moves, bookmarks_moved: moved, bookmark_sync_diff_ms_max: Math.round(slowestSyncMs), folder_looks_restored: folderLooksRestored };
  folderLooksRestored = 0;
  moves = 0;
  moved = 0;
  slowestSyncMs = 0;
  return taken;
}
