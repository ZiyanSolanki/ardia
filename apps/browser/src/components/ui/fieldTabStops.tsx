import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { TextInput } from "react-native";
import { PLATFORM_FEATURES } from "../../lib/platformFeatures";

type Stop = { field: RefObject<TextInput | null>; enabled: RefObject<boolean> };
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
      const ready = stops.filter((stop) => stop === from || (stop.enabled.current && stop.field.current));
      const at = ready.indexOf(from);
      if (at < 0 || ready.length < 2) return;
      ready[(at + (back ? ready.length - 1 : 1)) % ready.length].field.current?.focus();
      noteStep?.();
    },
  };
}

export function FieldTabStops({ children }: { children: ReactNode }) {
  const [stops] = useState(createTabStops);
  if (!PLATFORM_FEATURES.tabStepsDialogFields) return children;
  return <TabStopsContext.Provider value={stops}>{children}</TabStopsContext.Provider>;
}

export function useFieldTabStop(field: RefObject<TextInput | null>, enabled: boolean): ((back: boolean) => void) | null {
  const stops = useContext(TabStopsContext);
  const enabledNow = useRef(enabled);
  enabledNow.current = enabled;
  const [stop] = useState<Stop>(() => ({ field, enabled: enabledNow }));
  useEffect(() => stops?.join(stop), [stops, stop]);
  return stops && enabled ? (back) => stops.step(stop, back) : null;
}
