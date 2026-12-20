import { apiClient } from "./client";

export type OrderStatus = "accepted" | "gathering" | "on_the_way" | "delivered" | "cancelled";
/** Both are paid on delivery, to the courier: there is no online payment. */
export type PaymentMethod = "cash" | "card";
/** Recorded by the shop once the courier has the money. */
export type PaymentStatus = "unpaid" | "paid_on_delivery";

export interface OrderLine {
  id: string;
  material_id: string | null;
  furniture_id: string | null;
  product_name: string;
  unit: string;
  unit_price_uzs: number;
  quantity: number;
}

export interface Order {
  id: string;
  user_id: string;
  dealer_name: string;
  total_uzs: number;
  status: OrderStatus | string;
  delivery_address: string | null;
  phone: string | null;
  payment_method: PaymentMethod | string | null;
  /** Missing from an older server: treat as "unpaid". */
  payment_status?: PaymentStatus | string;
  /** Set when the order was cancelled: by "buyer", "seller" or "admin", and why. */
  cancelled_by: string | null;
  cancel_reason: string | null;
  created_at: string;
  lines: OrderLine[];
}

export interface OrderLineInput {
  /** Set for catalog materials: the server then uses the catalog's own price. */
  material_id: string | null;
  /** Set for catalog furniture: likewise priced by the server, never by the client. */
  furniture_id: string | null;
  /** Ignored by the server (it takes them from the catalog); kept for older servers. */
  product_name: string;
  unit: string;
  unit_price_uzs: number;
  /** The unit price the buyer saw: a different catalog price refuses the order (409 price_changed). */
  expected_unit_price_uzs?: number;
  quantity: number;
}

export interface OrderInput {
  dealer_name: string;
  lines: OrderLineInput[];
  delivery_address?: string | null;
  phone?: string | null;
  payment_method?: PaymentMethod | null;
  /** One per checkout of one shop's items: a retry with it returns the order already made. */
  idempotency_key?: string;
}

/** The 409 answers of POST /orders the checkout acts on. */
export type OrderConflict =
  | { code: "price_changed"; message: string; lines: Array<{ material_id: string | null; furniture_id: string | null; product_name: string; expected_unit_price_uzs: number; unit_price_uzs: number }> }
  | { code: "out_of_stock"; message: string; items: Array<{ material_id: string | null; furniture_id: string | null; product_name: string }> }
  | { code: "idempotency_conflict"; message: string };

/** The structured 409 inside an error thrown by createOrder, or null. */
export function orderConflict(err: unknown): OrderConflict | null {
  if (!(err instanceof Error)) return null;
  try {
    const detail = JSON.parse(err.message)?.detail;
    if (detail && typeof detail === "object" && typeof detail.code === "string" && typeof detail.message === "string") {
      return detail as OrderConflict;
    }
  } catch {
    /* not JSON */
  }
  return null;
}

export interface QuoteLine {
  material_id: string | null;
  furniture_id: string | null;
  available: boolean;
  /** Why not: the item is gone, has no price, or its shop marked it out of stock. */
  reason: "not_found" | "unpriced" | "out_of_stock" | null;
  product_name: string | null;
  unit: string | null;
  unit_price_uzs: number | null;
  store_id: string | null;
}

/** What cart lines cost now and whether they can still be ordered; orders nothing. */
export async function quoteLines(lines: Array<{ material_id: string | null; furniture_id: string | null }>): Promise<QuoteLine[]> {
  const out = await apiClient<{ lines: QuoteLine[] }>("/orders/quote", { method: "POST", body: JSON.stringify({ lines }) });
  return out.lines;
}

/** One order for one dealer; the server works out the total. */
export async function createOrder(input: OrderInput): Promise<Order> {
  return apiClient<Order>("/orders", { method: "POST", body: JSON.stringify(input) });
}

export async function getOrder(id: string): Promise<Order> {
  return apiClient<Order>(`/orders/${encodeURIComponent(id)}`);
}

/** The current user's orders, newest first. */
export async function listOrders(page = 1, perPage = 50): Promise<Order[]> {
  return apiClient<Order[]>(`/orders?page=${page}&per_page=${perPage}`);
}

/** Cancel one of your own orders; the server allows it only before the shop has started on it. */
export async function cancelOrder(id: string, reason?: string): Promise<Order> {
  return apiClient<Order>(`/orders/${encodeURIComponent(id)}/cancel`, {
    method: "POST",
    body: JSON.stringify(reason?.trim() ? { reason: reason.trim() } : {}),
  });
}
