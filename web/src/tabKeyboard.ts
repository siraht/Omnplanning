import type { KeyboardEvent } from "react";

/** Activates and focuses the adjacent ARIA tab using the standard horizontal tablist keys. */
export function activateTabFromKeyboard(event: KeyboardEvent<HTMLElement>): void {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[role='tab']:not(:disabled)"));
  const current = (event.target as HTMLElement).closest<HTMLButtonElement>("[role='tab']");
  const currentIndex = current ? tabs.indexOf(current) : -1;
  if (currentIndex < 0 || tabs.length === 0) return;
  event.preventDefault();
  const nextIndex = event.key === "Home"
    ? 0
    : event.key === "End"
      ? tabs.length - 1
      : event.key === "ArrowRight"
        ? (currentIndex + 1) % tabs.length
        : (currentIndex - 1 + tabs.length) % tabs.length;
  tabs[nextIndex].focus();
  tabs[nextIndex].click();
}
