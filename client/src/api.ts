export type Role = 'student' | 'teacher' | 'manager';
export type Status = 'pending' | 'confirmed' | 'rejected' | 'cancelled';
export interface User { id: number; name: string; role: Role }
export interface Resource { id: number; name: string; kind: 'room' | 'equipment'; requires_validation: number; teacher_only: number; active: number }
export interface Reservation { id: number; resource_id: number; user_id: number; start_ms: number; end_ms: number; status: Status }
export interface HistoryEntry { id: number; reservation_id: number; at_ms: number; actor_id: number | null; actor_role: string; from_status: Status | null; to_status: Status; note: string | null }

export class ApiError extends Error {}

export async function api<T>(userId: number | null, path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(userId ? { 'x-user-id': String(userId) } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: `Erreur ${res.status}` }));
    throw new ApiError(err.message ?? `Erreur ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export async function downloadCsv(userId: number): Promise<void> {
  const res = await fetch('/api/reservations/export.csv', { headers: { 'x-user-id': String(userId) } });
  if (!res.ok) throw new ApiError('Export impossible');
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: 'reservations.csv' });
  a.click();
  URL.revokeObjectURL(url);
}

/** Convertit la valeur d'un <input type="datetime-local"> (heure locale) en ISO avec décalage explicite. */
export function localToIso(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value; // le serveur renverra un message clair
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const pad = (n: number) => String(Math.trunc(Math.abs(n))).padStart(2, '0');
  return `${value.length === 16 ? value + ':00' : value}${sign}${pad(off / 60)}:${pad(off % 60)}`;
}

export const fmt = (ms: number) =>
  new Date(ms).toLocaleString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export const STATUS_LABEL: Record<Status, string> = {
  pending: 'En attente', confirmed: 'Confirmée', rejected: 'Refusée', cancelled: 'Annulée',
};
export const ROLE_LABEL: Record<Role, string> = { student: 'Étudiant', teacher: 'Enseignant', manager: 'Gestionnaire' };
