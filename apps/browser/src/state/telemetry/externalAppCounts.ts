import { externalAppCounts } from "../../platform/externalAppCounts";
import { countFor, type ConsentToken } from "./consentPeriod";

const counts = { allowed: 0, allowedAlways: 0, declined: 0, declinedClosingTab: 0 };

type ExternalAppOutcome = keyof typeof counts;

export const noteExternalApp = (outcome: ExternalAppOutcome) => void (counts[outcome] += 1);

export const noteExternalAppClosingTab = (consent: ConsentToken | null) => countFor(consent, () => void (counts.declinedClosingTab += 1));

let incomingLinksRefused = 0;

export const noteIncomingLinksRefused = (count: number) => void (incomingLinksRefused += count);

export function takeExternalAppCounts() {
  const launches = externalAppCounts.takeLaunches();
  const taken = {
    external_app_allows: counts.allowed,
    external_app_allows_always: counts.allowedAlways,
    external_app_declines: counts.declined,
    external_app_declines_closing_tab: counts.declinedClosingTab,
    external_app_launches: launches.opened,
    external_app_launches_refused: launches.refused,
    external_app_launches_automatic: launches.automatic,
    incoming_links_refused: incomingLinksRefused,
  };
  incomingLinksRefused = 0;
  for (const key of Object.keys(counts) as ExternalAppOutcome[]) counts[key] = 0;
  return taken;
}
