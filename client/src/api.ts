export type Role = 'student' | 'teacher' | 'manager';
export type Status = 'pending' | 'confirmed' | 'rejected' | 'cancelled';
export interface User { id: number; name: string; role: Role }
export interface Me { user: User; quota: number; active: number }
export interface Resource { id: number; name: string; kind: 'room' | 'equipment'; requires_validation: number; teacher_only: number; active: number }
export interface Reservation { id: number; resource_id: number; user_id: number; start_ms: number; end_ms: number; status: Status }
export interface Busy { start_ms: number; end_ms: number; status: Status; mine: boolean }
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

export const STATUS_LABEL: Record<Status, string> = {
  pending: 'En attente', confirmed: 'Confirmée', rejected: 'Refusée', cancelled: 'Annulée',
};
export const ROLE_LABEL: Record<Role, string> = { student: 'Étudiant·e', teacher: 'Enseignant·e', manager: 'Gestionnaire' };
