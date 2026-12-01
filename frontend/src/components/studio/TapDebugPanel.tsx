import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { clearTapLog, subscribeTapLog, tapDebugOn, tapLog, tapLogText, tapNote } from "@/lib/tapDebug";
import { usePipeSelection } from "@/features/studio/pipeSelection";

/**
 * The `?tapdebug=1` log on screen (phone QA, #414 3a): the newest lines at the top of the 3D, over
 * everything but taking no taps itself, and three buttons: copy, clear, hide. Renders nothing, and
 * subscribes to nothing, without the flag.
 */
export function TapDebugPanel() {
  if (!tapDebugOn()) return null;
  return <TapDebugPanelOn />;
}

/** The flag's own name, as the address writes it: not a word to translate. */
const TAG = "tapdebug";

function TapDebugPanelOn() {
  const { t } = useTranslation();
  const lines = useSyncExternalStore(subscribeTapLog, tapLog, tapLog);
  const [hidden, setHidden] = useState(false);
  const [copied, setCopied] = useState("");
  // The card's state, as a line of its own whenever it changes.
  useEffect(() => usePipeSelection.subscribe((s, prev) => {
    if (s.sel === prev.sel) return;
    tapNote("card", s.sel ? `open ${s.sel.kind} ${s.sel.key}` : "closed");
  }), []);

  const copy = async () => {
    const text = tapLogText();
    try {
      await navigator.clipboard.writeText(text);
      setCopied("✓");
    } catch {
      setCopied("✗");
    }
    window.setTimeout(() => setCopied(""), 1500);
  };

  const btn = "pointer-events-auto rounded bg-black/70 px-2 py-1 text-[11px] font-semibold text-white";
  return (
    <div data-tapdebug-panel="" className="pointer-events-none fixed inset-x-1 top-1 flex flex-col gap-1" style={{ zIndex: 2147483000 }}>
      <div className="flex gap-1">
        <span className="rounded bg-amber-400 px-2 py-1 text-[11px] font-bold text-black">{TAG}</span>
        <button type="button" className={btn} onClick={() => setHidden((h) => !h)}>{t(hidden ? "studio.santexnika.tapdebug.show" : "studio.santexnika.tapdebug.hide")}</button>
        <button type="button" className={btn} onClick={clearTapLog}>{t("studio.santexnika.tapdebug.clear")}</button>
        <button type="button" className={btn} onClick={() => void copy()}>{t("studio.santexnika.tapdebug.copy")} {copied}</button>
      </div>
      {!hidden && (
        <pre className="m-0 max-h-[32vh] overflow-hidden whitespace-pre-wrap rounded bg-black/70 p-1 font-mono text-[10px] leading-[12px] text-[#9ff5d0]">
          {[...lines].reverse().map((e) => `${String(e.t).padStart(6)} ${e.kind}${e.detail ? ` ${e.detail}` : ""}`).join("\n")}
        </pre>
      )}
    </div>
  );
}
