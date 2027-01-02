import * as React from "react";
import { wholePrice } from "@/components/ui/PriceInput";

/**
 * The price on the card of an own model. What is typed stays as it is ("12.50", "1,500,000") until the field is
 * left, and then shows as the whole so'm it was taken for; each key that changes that sum sends it.
 */
export function PriceField({ value, onSet, title }: { value: number | undefined; onSet(priceUzs: number): void; title: string }) {
  const [typed, setTyped] = React.useState<string | null>(null);
  return (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={typed ?? value ?? 0}
      onChange={(e) => {
        setTyped(e.target.value);
        const sum = wholePrice(e.target.value);
        if (sum !== value) onSet(sum);
      }}
      onBlur={() => setTyped(null)}
      className="w-full text-[10px] text-ink-muted bg-card-soft border border-line rounded px-1 py-0.5 hover:border-brand/40 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
      title={title}
    />
  );
}
