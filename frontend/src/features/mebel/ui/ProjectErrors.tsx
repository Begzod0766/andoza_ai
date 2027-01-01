import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { TKey } from "@/i18n";
import type { Warning } from "@/features/mebel/engine";
import { isProjectWide } from "./errorField";

/** Errors a button gave rise to, pressed where the top of the pane is out of sight. */
const PRESSED = ["too_many_cabinets", "too_many_free"];

/** What is wrong with the project as a whole, at the top of the settings: on a phone they are all there is to see. */
export function ProjectErrors({ errors }: { errors: Warning[] }) {
  const { t } = useTranslation();
  const wide = errors.filter(isProjectWide);
  const box = useRef<HTMLDivElement>(null);
  const pressed = wide.some((e) => PRESSED.includes(e.code));
  useEffect(() => {
    if (pressed) box.current?.scrollIntoView?.({ block: "nearest" });
  }, [pressed]);
  if (wide.length === 0) return null;
  return (
    <div ref={box} role="alert" data-testid="project-errors" className="mb-3 scroll-mt-4 rounded-xl bg-red-500/10 p-3 text-sm font-semibold text-red-500">
      {wide.map((e) => <p key={e.code}>{t(`mebel.error.${e.code}` as TKey, e.params)}</p>)}
    </div>
  );
}
