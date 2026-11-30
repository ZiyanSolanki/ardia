import { PLATFORM_FEATURES as MAC_APP_FEATURES, type PlatformFeatures } from "./platformFeatures.ts";

export type { PlatformFeatures } from "./platformFeatures.ts";

export const PLATFORM_FEATURES: PlatformFeatures = { ...MAC_APP_FEATURES, tabStepsDialogFields: false };
