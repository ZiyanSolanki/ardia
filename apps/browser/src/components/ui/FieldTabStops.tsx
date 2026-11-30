import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { PLATFORM_FEATURES } from "../../lib/platformFeatures";

type Place = readonly [top: number, left: number];
type Stop = { enter: RefObject<() => void>; locate: RefObject<(found: (place: Place) => void) => void>; place: Place | null };
type TabStops = { join(stop: Stop): () => void; step(from: Stop, back: boolean): void };
type Scope = { stops: TabStops; count: number };

const TabStopsContext = createContext<Scope | null>(null);
let noteStep: (() => void) | null = null;

export const watchFieldTabSteps = (note: () => void) => void (noteStep = note);

const reads = (a: Stop, b: Stop) => (a.place && b.place ? a.place[0] - b.place[0] || a.place[1] - b.place[1] : 0);

function createTabStops(onCount: (count: number) => void): TabStops {
  const stops: Stop[] = [];
  const relocate = () => {
    for (const stop of stops) stop.locate.current((place) => (stop.place = place));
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
      const ordered = stops.map((stop, at) => ({ stop, at })).sort((a, b) => reads(a.stop, b.stop) || a.at - b.at);
      const at = ordered.findIndex((entry) => entry.stop === from);
      if (at < 0 || ordered.length < 2) return;
      ordered[(at + (back ? ordered.length - 1 : 1)) % ordered.length].stop.enter.current();
      noteStep?.();
      relocate();
    },
  };
}

export function FieldTabStops({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);
  const [stops] = useState(() => createTabStops(setCount));
  const scope = useMemo(() => ({ stops, count }), [stops, count]);
  if (!PLATFORM_FEATURES.tabStepsDialogFields) return children;
  return <TabStopsContext.Provider value={scope}>{children}</TabStopsContext.Provider>;
}

export function useFieldTabStop(enter: () => void, locate: (found: (place: Place) => void) => void, joins: boolean): ((back: boolean) => void) | null {
  const scope = useContext(TabStopsContext);
  const enterNow = useRef(enter);
  enterNow.current = enter;
  const locateNow = useRef(locate);
  locateNow.current = locate;
  const [stop] = useState<Stop>(() => ({ enter: enterNow, locate: locateNow, place: null }));
  const stops = scope?.stops;
  useEffect(() => (joins ? stops?.join(stop) : undefined), [stops, stop, joins]);
  return scope && joins && scope.count > 1 ? (back) => scope.stops.step(stop, back) : null;
}
