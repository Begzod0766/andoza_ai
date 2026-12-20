import { useEffect, useState, type RefObject } from "react";

/**
 * The on-screen keyboard and a sheet pinned to the bottom of the screen (review #23, 2026-12-20).
 *
 * In the app's iOS WKWebView the keyboard does not shrink the layout viewport: a `fixed bottom-0`
 * sheet stays where it was and the keyboard covers its lower half — the bathroom plumbing panel's
 * «Balandligi, sm» field sat right under it. The field's own `scrollIntoView` on focus could not
 * help either: it ran before the keyboard was up, and only scrolled the field to the middle of a
 * sheet that was itself half hidden. Only the *visual* viewport shrinks, so it is what we read.
 *
 * Android's WebView resizes the layout viewport instead (the inset then stays 0 and the sheet moves
 * up by itself); the field still has to be scrolled back into view once the resize lands.
 */

/** Below this a difference is the browser's own toolbar or rounding, not a keyboard. */
const MIN_KEYBOARD_PX = 80;

export interface KeyboardInset {
  /** How far the keyboard reaches up over the layout viewport's bottom, in CSS px (0: no keyboard). */
  inset: number;
  /** The height left visible above it, in CSS px. */
  visibleHeight: number;
}

/** The keyboard's overlap now, from `window.visualViewport`; 0 where there is none. */
export function readKeyboardInset(win: Window = window): KeyboardInset {
  const vv = win.visualViewport;
  if (!vv) return { inset: 0, visibleHeight: win.innerHeight };
  const covered = Math.round(win.innerHeight - vv.height - vv.offsetTop);
  return { inset: covered >= MIN_KEYBOARD_PX ? covered : 0, visibleHeight: Math.round(vv.height) };
}

const EDITABLE = "input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]), textarea, [contenteditable=''], [contenteditable=true]";

/** Scrolls *container* (not the page) so *field* sits in the middle of what the container shows. */
export function centerFieldIn(container: HTMLElement, field: HTMLElement): void {
  const box = container.getBoundingClientRect();
  const el = field.getBoundingClientRect();
  const delta = el.top - box.top - (box.height - el.height) / 2;
  if (Math.abs(delta) > 1) container.scrollTop += delta;
}

/**
 * Keeps the focused text/number field of the scroll container *scrollRef* in view while the keyboard
 * is up, and returns the keyboard's overlap, so the sheet can sit on top of the keyboard
 * (`style={{ bottom: inset }}`) instead of under it. Every field in the container is covered, not only
 * the ones that remembered an onFocus handler.
 */
export function useKeyboardInset(scrollRef: RefObject<HTMLElement | null>, active = true): KeyboardInset {
  const [state, setState] = useState<KeyboardInset>(() =>
    typeof window === "undefined" ? { inset: 0, visibleHeight: 0 } : readKeyboardInset(),
  );

  useEffect(() => {
    if (!active || typeof window === "undefined") return;
    const vv = window.visualViewport;
    let frame = 0;
    const keepFocusedInView = () => {
      cancelAnimationFrame(frame);
      // After the sheet has re-rendered at its new bottom: measure the layout it ends up with.
      frame = requestAnimationFrame(() => {
        const container = scrollRef.current;
        const field = document.activeElement as HTMLElement | null;
        if (container && field && container.contains(field) && field.matches(EDITABLE)) centerFieldIn(container, field);
      });
    };
    const update = () => {
      const next = readKeyboardInset();
      setState((prev) => (prev.inset === next.inset && prev.visibleHeight === next.visibleHeight ? prev : next));
      keepFocusedInView();
    };
    // A field focused while the keyboard is already up (moving between fields) resizes nothing.
    const onFocusIn = (e: FocusEvent) => {
      if (scrollRef.current?.contains(e.target as Node)) keepFocusedInView();
    };
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    document.addEventListener("focusin", onFocusIn);
    update();
    return () => {
      cancelAnimationFrame(frame);
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [active, scrollRef]);

  return active ? state : { inset: 0, visibleHeight: state.visibleHeight };
}
