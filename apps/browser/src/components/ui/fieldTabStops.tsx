import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { PLATFORM_FEATURES } from "../../lib/platformFeatures";

type Stop = { enter: RefObject<() => void>; enabled: RefObject<boolean> };
type TabStops = { join(stop: Stop): () => void; step(from: Stop, back: boolean): void };

const TabStopsContext = createContext<TabStops | null>(null);
let noteStep: (() => void) | null = null;

export const watchFieldTabSteps = (note: () => void) => void (noteStep = note);

function createTabStops(): TabStops {
  const stops: Stop[] = [];
  return {
    join(stop) {
      stops.push(stop);
      return () => void stops.splice(stops.indexOf(stop), 1);
    },
    step(from, back) {
      const ready = stops.filter((stop) => stop === from || stop.enabled.current);
      const at = ready.indexOf(from);
      if (at < 0 || ready.length < 2) return;
      ready[(at + (back ? ready.length - 1 : 1)) % ready.length].enter.current();
      noteStep?.();
    },
  };
}

export function FieldTabStops({ children }: { children: ReactNode }) {
  const [stops] = useState(createTabStops);
  if (!PLATFORM_FEATURES.tabStepsDialogFields) return children;
  return <TabStopsContext.Provider value={stops}>{children}</TabStopsContext.Provider>;
}

export function useFieldTabStop(enter: () => void, enabled: boolean): ((back: boolean) => void) | null {
  const stops = useContext(TabStopsContext);
  const enterNow = useRef(enter);
  enterNow.current = enter;
  const enabledNow = useRef(enabled);
  enabledNow.current = enabled;
  const [stop] = useState<Stop>(() => ({ enter: enterNow, enabled: enabledNow }));
  useEffect(() => stops?.join(stop), [stops, stop]);
  return stops && enabled ? (back) => stops.step(stop, back) : null;
}
