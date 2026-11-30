import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { TextInput } from "react-native";

export type ExtraKey = { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean };

export type ExtraKeyProps = { extraKeys?: readonly ExtraKey[]; onExtraKey?: (pressed: ExtraKey) => boolean };

export function useKeyDownEvents(base: readonly ExtraKey[] | undefined, extra: readonly ExtraKey[] | undefined): ExtraKey[] | undefined {
  return useMemo(() => (extra?.length ? [...(base ?? []), ...extra] : base ? [...base] : undefined), [base, extra]);
}

export const HELD_ESCAPE_GAP_MS = 1200;

const ESCAPE_UP = [{ key: "Escape" }];

const MODIFIER_KEYS = new Set([
  "Alt",
  "AltGraph",
  "CapsLock",
  "Control",
  "Fn",
  "FnLock",
  "Hyper",
  "Meta",
  "NumLock",
  "OS",
  "ScrollLock",
  "Shift",
  "Super",
  "Symbol",
  "SymbolLock",
]);

export type HeldEscape = { downAt: number | null };

export const ESCAPE_RELEASED: HeldEscape = { downAt: null };

export function escapeDown(state: HeldEscape, now: number, repeat?: boolean): { state: HeldEscape; held: boolean } {
  return {
    state: { downAt: now },
    held: typeof repeat === "boolean" ? repeat : state.downAt !== null && now - state.downAt < HELD_ESCAPE_GAP_MS,
  };
}

export function heldEscapeKeyDown(state: HeldEscape, key: string, now: number, repeat?: boolean): { state: HeldEscape; held: boolean } {
  if (key === "Escape") return escapeDown(state, now, repeat);
  if (MODIFIER_KEYS.has(key)) return { state, held: false };
  return { state: ESCAPE_RELEASED, held: false };
}

type KeyEventLike = { nativeEvent: { key: string; repeat?: boolean } };

export function createHeldEscape(now: () => number = Date.now) {
  let state = ESCAPE_RELEASED;
  const up = (e: KeyEventLike) => void (e.nativeEvent.key === "Escape" && (state = ESCAPE_RELEASED));
  return {
    down(e: KeyEventLike) {
      const next = heldEscapeKeyDown(state, e.nativeEvent.key, now(), e.nativeEvent.repeat);
      state = next.state;
      return next.held;
    },
    up,
    release: () => void (state = ESCAPE_RELEASED),
    upProps: { keyUpEvents: ESCAPE_UP, onKeyUp: up },
  };
}

const sharedHeldEscape = createHeldEscape();

export function useHeldEscape() {
  return sharedHeldEscape;
}

type Place = readonly [top: number, left: number];
type TabStop = { enter: () => void; locate: (found: (place: Place) => void) => void; place: Place | null };
export type TabStops = { join(stop: TabStop): () => void; step(from: TabStop, back: boolean): void };

export const TabStopsContext = createContext<{ stops: TabStops; count: number } | null>(null);
let noteTabStep: (() => void) | null = null;

export const watchFieldTabSteps = (note: () => void) => void (noteTabStep = note);

const readsBefore = (a: Place | null, b: Place | null) => (a && b ? a[0] - b[0] || a[1] - b[1] : 0);

export function createTabStops(onCount: (count: number) => void): TabStops {
  const stops: TabStop[] = [];
  const relocate = () => {
    for (const stop of stops) stop.locate((place) => (stop.place = place));
  };
  return {
    join(stop) {
      stops.push(stop);
      onCount(stops.length);
      relocate();
      return () => {
        stops.splice(stops.indexOf(stop), 1);
        onCount(stops.length);
      };
    },
    step(from, back) {
      const placed = stops.every((stop) => stop.place);
      const ordered = placed ? stops.map((stop, at) => ({ stop, at })).sort((a, b) => readsBefore(a.stop.place, b.stop.place) || a.at - b.at).map((entry) => entry.stop) : stops;
      const at = ordered.indexOf(from);
      if (at < 0 || ordered.length < 2) return;
      ordered[(at + (back ? ordered.length - 1 : 1)) % ordered.length]?.enter();
      noteTabStep?.();
      relocate();
    },
  };
}

const TAB_KEYS = [false, true].map((shiftKey) => ({ key: "Tab", shiftKey, altKey: false, ctrlKey: false, metaKey: false }));

export function useFieldTabStop(value: string, joins: boolean, takesTab: boolean, keys: ExtraKey[] | undefined) {
  const scope = useContext(TabStopsContext);
  const input = useRef<TextInput>(null);
  const length = useRef(value.length);
  length.current = value.length;
  const [stop] = useState<TabStop>(() => ({
    enter: () => {
      input.current?.focus();
      input.current?.setSelection(0, length.current);
    },
    locate: (found) => input.current?.measureInWindow((x, y) => found([y, x])),
    place: null,
  }));
  const stops = scope?.stops;
  useEffect(() => (joins ? stops?.join(stop) : undefined), [stops, stop, joins]);
  const steps = !!scope && joins && takesTab && scope.count > 1;
  const withTab = useMemo(() => (steps ? [...(keys ?? []), ...TAB_KEYS] : keys), [steps, keys]);
  const step = (pressed: ExtraKey) => {
    if (!steps || pressed.key !== "Tab" || pressed.altKey || pressed.ctrlKey || pressed.metaKey) return false;
    stops?.step(stop, !!pressed.shiftKey);
    return true;
  };
  return { input, keys: withTab, step };
}
