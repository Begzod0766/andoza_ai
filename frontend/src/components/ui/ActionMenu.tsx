import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface MenuAction {
  label: string;
  onSelect: () => void;
  /** Red, for a delete. */
  destructive?: boolean;
  /** Shown but not to be chosen for now; the page says why. */
  disabled?: boolean;
}

/** How close to the screen's edge a moved list comes, px. */
const EDGE = 8;

/**
 * A button that opens a short list of actions under it (`role="menu"`). Opening moves focus to
 * the first item; arrows, Home and End move between items; Escape or a choice closes it and gives
 * focus back to the button; a click elsewhere or tabbing out closes it too. A list that would run
 * off the screen's side is moved back onto it. Used for the products
 * tab's "Qo'shish ▾" and a row's "⋯".
 */
export function ActionMenu({ label, trigger, actions, triggerClassName, align = "end", onOpen }: {
  /** The trigger's accessible name. */
  label: string;
  trigger: ReactNode;
  actions: MenuAction[];
  triggerClassName?: string;
  align?: "start" | "end";
  /** The list is opening: time to get ready what a choice will need. */
  onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const items = useRef<Array<HTMLButtonElement | null>>([]);

  const menu = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    if (!open || !menu.current) return setShift(0);
    const { left, right } = menu.current.getBoundingClientRect();
    const screen = document.documentElement.clientWidth;
    setShift(left < 0 ? EDGE - left : right > screen ? screen - EDGE - right : 0);
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    items.current[0]?.focus();
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = items.current.filter((x): x is HTMLButtonElement => x !== null);
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const move: Record<string, number> = {
      ArrowDown: (at + 1) % list.length,
      ArrowUp: (at - 1 + list.length) % list.length,
      Home: 0,
      End: list.length - 1,
    };
    if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    } else if (e.key in move) {
      e.preventDefault();
      list[move[e.key]]?.focus();
    }
  };

  return (
    <div
      ref={root}
      className="relative shrink-0"
      onBlur={(e) => { if (open && !root.current?.contains(e.relatedTarget as Node | null)) setOpen(false); }}
    >
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); if (!open) onOpen?.(); setOpen(!open); }}
        className={cn(
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B84F5]/70",
          triggerClassName,
        )}
      >
        {trigger}
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          onKeyDown={onKeyDown}
          style={shift ? { transform: `translateX(${shift}px)` } : undefined}
          className={cn(
            "absolute top-full z-30 mt-1 min-w-[10rem] overflow-hidden rounded-xl border border-line bg-card py-1 shadow-lg",
            align === "end" ? "right-0" : "left-0",
          )}
        >
          {actions.map((a, i) => (
            <button
              key={a.label}
              ref={(el) => { items.current[i] = el; }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              // not `disabled`: the arrows stop at every item, and a disabled one takes no focus
              aria-disabled={a.disabled || undefined}
              onClick={(e) => { e.stopPropagation(); if (a.disabled) return; close(true); a.onSelect(); }}
              className={cn(
                "block w-full px-3 py-2 text-left text-sm hover:bg-ink/10 focus-visible:bg-ink/10 focus-visible:outline-none",
                a.destructive ? "text-red-500" : "text-ink",
                a.disabled && "cursor-not-allowed opacity-50",
              )}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
