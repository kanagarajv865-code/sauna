import { useEffect, type RefObject } from "react";

export const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  'button:not([disabled]):not([aria-disabled="true"])',
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

export function isElementVisible(el: HTMLElement): boolean {
  if (el.hidden) return false;
  if (el.getAttribute("aria-hidden") === "true") return false;
  if (el.closest?.('[aria-hidden="true"], [inert]')) return false;

  if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
    let current: HTMLElement | null = el;
    while (current) {
      if (current.hidden) return false;
      const style = window.getComputedStyle(current);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.visibility === "collapse"
      ) {
        return false;
      }
      current = current.parentElement;
    }
  }

  return true;
}

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  if (!isElementVisible(container)) return [];
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => {
    if (el.hasAttribute("disabled")) return false;
    return isElementVisible(el);
  });
}

export function trapTabKey(
  event: Pick<KeyboardEvent, "key" | "shiftKey" | "preventDefault">,
  container: HTMLElement,
  activeElement: Element | null = typeof document !== "undefined" ? document.activeElement : null,
): boolean {
  if (event.key !== "Tab") return false;

  const focusables = getFocusableElements(container);
  if (focusables.length === 0) {
    event.preventDefault();
    container.focus();
    return true;
  }

  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (!first || !last) {
    event.preventDefault();
    container.focus();
    return true;
  }
  const active = activeElement as HTMLElement | null;

  if (!active || !container.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return true;
  }

  if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
    return true;
  }

  if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
    return true;
  }

  return false;
}

export function getNextRovingIndex(
  key: string,
  currentIndex: number,
  count: number,
  orientation: "horizontal" | "vertical" | "both" = "horizontal",
): number | null {
  if (count <= 0) return null;
  const allowHorizontal = orientation === "horizontal" || orientation === "both";
  const allowVertical = orientation === "vertical" || orientation === "both";

  if ((allowHorizontal && key === "ArrowRight") || (allowVertical && key === "ArrowDown")) {
    return (currentIndex + 1) % count;
  }
  if ((allowHorizontal && key === "ArrowLeft") || (allowVertical && key === "ArrowUp")) {
    return (currentIndex - 1 + count) % count;
  }
  if (key === "Home") {
    return 0;
  }
  if (key === "End") {
    return count - 1;
  }
  return null;
}

export function useFocusTrap({
  active,
  containerRef,
  initialFocusRef,
  restoreFocusRef,
  onEscape,
}: {
  active: boolean;
  containerRef: RefObject<HTMLElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
  restoreFocusRef?: RefObject<HTMLElement | null>;
  onEscape?: () => void;
}) {
  useEffect(() => {
    if (!active) return;

    const previouslyFocused =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const container = containerRef.current;
    if (container) {
      const target =
        initialFocusRef?.current ?? getFocusableElements(container)[0] ?? container;
      // Defer one microtask/frame so elements mounted in the same render are focusable.
      const raf = window.requestAnimationFrame(() => {
        if (isElementVisible(container) && isElementVisible(target)) {
          target.focus();
        }
      });

      const onKeyDown = (event: KeyboardEvent) => {
        const currentContainer = containerRef.current;
        if (!currentContainer || !isElementVisible(currentContainer)) {
          return;
        }
        if (event.key === "Escape") {
          if (onEscape) {
            event.preventDefault();
            onEscape();
          }
          return;
        }
        if (event.key === "Tab") {
          trapTabKey(event, currentContainer);
        }
      };

      document.addEventListener("keydown", onKeyDown);

      return () => {
        window.cancelAnimationFrame(raf);
        document.removeEventListener("keydown", onKeyDown);
        const restoreTarget = restoreFocusRef?.current ?? previouslyFocused;
        if (restoreTarget && document.contains(restoreTarget) && isElementVisible(restoreTarget)) {
          restoreTarget.focus();
        }
      };
    }

    return undefined;
  }, [active, containerRef, initialFocusRef, restoreFocusRef, onEscape]);
}
