import { addSyncedProfile } from "./profileLinks";
import { markDeviceRemoved, markRemoved } from "./profileRemoval";
import { markOpenTabsSynced } from "./openTabCloses";
import type { DataType, SyncDoc } from "./syncDoc";

export const SYNC_WRITES_CLOSED = "Sync is starting, locked or turning off, so nothing was changed; try again once Settings › General shows it running.";

export function syncDocEdits(current: () => SyncDoc, changed: () => void, writesOpen: () => boolean = () => true) {
  const whileWritesOpen = <T>(write: () => T): Promise<T> => (writesOpen() ? Promise.resolve(write()) : Promise.reject(new Error(SYNC_WRITES_CLOSED)));
  const edits = {
    setTypeSynced: (type: DataType, enabled: boolean): void => void ((current().types = { ...current().types, [type]: enabled }), changed()),
    setProfileSynced(profileId: string, enabled: boolean) {
      const doc = current();
      const link = doc.profiles[profileId];
      if (!link) return;
      const { retire: _retire, ...kept } = link;
      doc.profiles[profileId] = enabled ? { ...kept, enabled } : { ...link, enabled, retire: true };
      changed();
    },
    setOpenTabsSynced: (profileId: string, on: boolean): void => void (markOpenTabsSynced(current(), profileId, on), changed()),
    addRemoteProfile(syncId: string): string | null {
      const added = addSyncedProfile(current(), syncId);
      if (added !== undefined) changed();
      return added ?? null;
    },
    removeRemoteProfile: (syncId: string): boolean => markRemoved(current(), syncId) && (changed(), true),
    removeSyncedDevice: (id: string): boolean => markDeviceRemoved(current(), id) && (changed(), true),
  };
  return {
    ...edits,
    addRemoteProfileAndWait: (syncId: string): Promise<string | null> => whileWritesOpen(() => edits.addRemoteProfile(syncId)),
    removeRemoteProfileAndWait: (syncId: string): Promise<boolean> => whileWritesOpen(() => edits.removeRemoteProfile(syncId)),
  };
}
