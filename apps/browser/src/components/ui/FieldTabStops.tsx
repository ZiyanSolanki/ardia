import { useMemo, useState, type ReactNode } from "react";
import { PLATFORM_FEATURES } from "../../lib/platformFeatures";
import { createTabStops, TabStopsContext } from "./fieldKeys";

export function FieldTabStops({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);
  const [stops] = useState(() => createTabStops(setCount));
  const scope = useMemo(() => ({ stops, count }), [stops, count]);
  if (!PLATFORM_FEATURES.tabStepsDialogFields) return children;
  return <TabStopsContext.Provider value={scope}>{children}</TabStopsContext.Provider>;
}
