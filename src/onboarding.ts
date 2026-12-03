/*
 * First-run checklist state. The card shows on the home board until the member
 * has done the three starter steps (or dismisses it), then never again.
 */

const KEY = "bramwell.checklist.dismissed.v1";

export function checklistDismissed(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function dismissChecklist(): void {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    /* storage blocked */
  }
}
