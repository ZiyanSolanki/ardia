import { useBrowser } from "../browser/store";
import { without } from "../browser/model";
import { noteFolderLooksPruned } from "../telemetry/bookmarkMoves";
import { flatFromStore, type Flat } from "./flatBookmarks";

export function pruneGoneLooks(engine: string, confirmed: Flat) {
  const s = useBrowser.getState();
  const missing = Object.keys(s.folderLooks).filter((id) => s.folderLooks[id]!.engine === engine && !confirmed.nodes.has(id));
  if (!missing.length) return;
  const shown = flatFromStore(s.bookmarks, engine).nodes;
  const gone = missing.filter((id) => !shown.has(id));
  if (!gone.length) return;
  useBrowser.setState({ folderLooks: without(s.folderLooks, gone) });
  noteFolderLooksPruned(gone.length);
}

export function confirmWritten(state: { shadow: Flat | null }, engine: string, written: Flat) {
  state.shadow = written;
  pruneGoneLooks(engine, written);
}
