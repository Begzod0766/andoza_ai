import { apiClient } from "./client";
import { invalidateApartments } from "@/lib/queryClient";

// ---------- Apartment types ----------

export interface Apartment {
  id: string;
  name: string;
  address: string | null;
  developer: string | null;
  created_at: string;
  /** Earliest active room. The rooms array itself is ordered by last edit. */
  first_room_id?: string | null;
  rooms?: ApartmentRoom[];
}

export interface ApartmentRoom {
  id: string;
  name: string;
  floor_area: number | null;
  room_type?: string | null;
  thumbnail_url?: string | null;
}

export interface CreateApartmentData {
  name: string;
  address?: string;
  developer?: string;
}

// ---------- Apartments ----------

export async function getApartments(includeDeleted: boolean = false): Promise<Apartment[]> {
  const url = `/apartments${includeDeleted ? "?include_deleted=true" : ""}`;
  return apiClient<Apartment[]>(url);
}

export async function createApartment(
  data: CreateApartmentData
): Promise<Apartment> {
  const apartment = await apiClient<Apartment>("/apartments", {
    method: "POST",
    body: JSON.stringify(data),
  });
  invalidateApartments();
  return apartment;
}

/** Deletes the project and every room in it, for good (the mobile app's "Loyihani o'chirish"). */
export async function deleteApartment(apartmentId: string): Promise<void> {
  await apiClient<void>(`/apartments/${apartmentId}`, { method: "DELETE" });
  invalidateApartments();
}
