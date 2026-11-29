import { useBrowser } from "../browser/store";
import { without } from "../browser/model";
import { noteFolderLooksPruned } from "../telemetry/bookmarkMoves";
import { flatFromStore, type Flat } from "./flatBookmarks";

export function pruneGoneLooks(engine: string, gone: (id: string) => boolean) {
  const s = useBrowser.getState();
  if (!s.bookmarksReady[engine]) return;
  const missing = Object.keys(s.folderLooks).filter((id) => s.folderLooks[id]!.engine === engine && gone(id));
  if (!missing.length) return;
  const shown = flatFromStore(s.bookmarks, engine).nodes;
  const ids = missing.filter((id) => !shown.has(id));
  if (!ids.length) return;
  useBrowser.setState({ folderLooks: without(s.folderLooks, ids) });
  noteFolderLooksPruned(ids.length);
}

export function confirmWritten(state: { shadow: Flat | null }, engine: string, written: Flat) {
  const before = state.shadow;
  state.shadow = written;
  if (before) pruneGoneLooks(engine, (id) => before.nodes.has(id) && !written.nodes.has(id));
}
