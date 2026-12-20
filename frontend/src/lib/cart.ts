/**
 * The shop cart, kept in localStorage per account (review item 07, 2026-12-20): a page reload
 * keeps it, and signing out or into another account never shows someone else's cart.
 *
 * Next to the items it keeps one idempotency key per shop checkout (item 06): the same shop's
 * same order sent again (a lost answer, a double tap, a reload mid-checkout) carries the same
 * key, so the server answers with the order already made instead of making a second one.
 */
import { useCallback, useEffect, useState } from "react";

export interface CartItem {
  id: string;
  /** Set for catalog materials; the server looks their price up itself. */
  materialId: string | null;
  /** Set for catalog furniture; likewise priced by the server. */
  furnitureId: string | null;
  /** The shop it belongs to — one order goes to one shop. Null for shop-less items. */
  storeId: string | null;
  name: string;
  /** The unit price the buyer sees, sent as expected_unit_price_uzs. */
  price: number;
  quantity: number;
  dealer: string;
  unit: string;
  /** Set when a refresh found the price changed: what it was. Cleared once confirmed. */
  previousPrice?: number;
  /** Set when it can no longer be ordered: gone from the catalog, no price, out of stock. */
  unavailable?: "not_found" | "unpriced" | "out_of_stock";
}

/** One shop's checkout: the key, and what it was for (a different order gets a new key). */
export interface CheckoutKey {
  key: string;
  signature: string;
}

export interface CartState {
  items: CartItem[];
  keys: Record<string, CheckoutKey>;
}

const PREFIX = "andoza.cart.v1.";
const EMPTY: CartState = { items: [], keys: {} };

/** Whose cart: the account id, or "anon" when nobody is signed in. */
export function cartOwner(userId: string | null | undefined): string {
  return userId || "anon";
}

export function cartStorageKey(owner: string): string {
  return PREFIX + owner;
}

function isItem(x: unknown): x is CartItem {
  const i = x as CartItem;
  return !!i && typeof i.id === "string" && typeof i.name === "string" && typeof i.price === "number"
    && typeof i.quantity === "number" && i.quantity > 0;
}

export function loadCart(owner: string): CartState {
  try {
    const raw = localStorage.getItem(cartStorageKey(owner));
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<CartState>;
    const items = Array.isArray(parsed.items) ? parsed.items.filter(isItem) : [];
    const keys = parsed.keys && typeof parsed.keys === "object" ? parsed.keys : {};
    return { items, keys };
  } catch {
    return EMPTY; // unreadable or storage blocked: start empty rather than break the shop
  }
}

export function saveCart(owner: string, state: CartState): void {
  try {
    if (state.items.length === 0 && Object.keys(state.keys).length === 0) localStorage.removeItem(cartStorageKey(owner));
    else localStorage.setItem(cartStorageKey(owner), JSON.stringify(state));
  } catch {
    /* storage full or blocked: the cart still works for this visit */
  }
}

/** What makes two checkouts of one shop the same order (mirrors the server's fingerprint). */
export function checkoutSignature(
  dealer: string,
  items: CartItem[],
  delivery: { address: string; phone: string; paymentMethod: string },
): string {
  const lines = items
    .map((i) => [i.materialId, i.furnitureId, i.quantity.toFixed(2)] as const)
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return JSON.stringify({ dealer, ...delivery, lines });
}

function newKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // Older WebViews: a v4-shaped UUID from Math.random is enough to tell checkouts apart.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/**
 * The signed-in account's cart. Switching account swaps to that account's own stored cart in
 * the same render, so no frame ever shows the previous account's items.
 */
export function usePersistedCart(userId: string | null | undefined) {
  const owner = cartOwner(userId);
  const [state, setState] = useState<{ owner: string } & CartState>(() => ({ owner, ...loadCart(owner) }));

  let current = state;
  if (state.owner !== owner) {
    current = { owner, ...loadCart(owner) };
    setState(current);
  }

  useEffect(() => {
    saveCart(state.owner, { items: state.items, keys: state.keys });
  }, [state]);

  const setItems = useCallback((update: (prev: CartItem[]) => CartItem[]) => {
    setState((s) => ({ ...s, items: update(s.items) }));
  }, []);

  /** The key for this shop's checkout: the stored one when it is the same order, else a new one.
   *  Written to storage at once, before the request leaves, so a reload mid-request keeps it. */
  const keyFor = useCallback((shop: string, signature: string): string => {
    const stored = loadCart(owner).keys[shop];
    const key = stored && stored.signature === signature ? stored.key : newKey();
    const latest = loadCart(owner);
    saveCart(owner, { ...latest, keys: { ...latest.keys, [shop]: { key, signature } } });
    setState((s) => ({ ...s, keys: { ...s.keys, [shop]: { key, signature } } }));
    return key;
  }, [owner]);

  /** That shop's order was made: its key is done with. */
  const forgetKey = useCallback((shop: string) => {
    setState((s) => {
      const keys = { ...s.keys };
      delete keys[shop];
      return { ...s, keys };
    });
  }, []);

  return { owner, items: current.items, setItems, keyFor, forgetKey };
}
