import { consentedCount } from "./consentedCount";

const steps = consentedCount();

export const noteDialogFieldTabStep = () => steps.note();

export const takeDialogFieldTabCounts = () => ({ dialog_field_tab_steps: steps.take() });
