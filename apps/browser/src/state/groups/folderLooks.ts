import { TAB_GROUP_COLORS } from "@ardia/core/src/tabGroups.ts";
import { isFields, isString } from "../../lib/decode";
import type { FolderLook, GroupColor } from "../browser/types";

const LOOK_COLORS: ReadonlySet<unknown> = new Set<GroupColor>([...TAB_GROUP_COLORS, "none"]);

function lookFrom(v: unknown): FolderLook | null {
  if (!isFields(v)) return null;
  const icon = v.icon === null || isString(v.icon) ? v.icon : undefined;
  const color = v.color === null || LOOK_COLORS.has(v.color) ? (v.color as GroupColor | null) : undefined;
  if (icon === undefined || color === undefined || (!icon && !color)) return null;
  return isString(v.engine) ? { icon, color, engine: v.engine } : { icon, color };
}

export function folderLooksFrom(v: unknown): Record<string, FolderLook> {
  const looks: Record<string, FolderLook> = {};
  if (!isFields(v)) return looks;
  for (const [id, value] of Object.entries(v)) {
    const look = id in Object.prototype ? null : lookFrom(value);
    if (look) looks[id] = look;
  }
  return looks;
}
