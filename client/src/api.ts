export type Role = 'student' | 'teacher' | 'manager';
export type Status = 'pending' | 'confirmed' | 'rejected' | 'cancelled';
export interface User { id: number; name: string; role: Role; login: string | null }
export interface Me { user: User; quota: number; active: number }
export interface Resource { id: number; name: string; kind: 'room' | 'equipment'; requires_validation: number; teacher_only: number; active: number }
export interface Reservation { id: number; resource_id: number; user_id: number; start_ms: number; end_ms: number; status: Status; reason: string | null }
export interface Busy { start_ms: number; end_ms: number; status: Status; mine: boolean }
export interface HistoryEntry { id: number; reservation_id: number; at_ms: number; actor_id: number | null; actor_role: string; from_status: Status | null; to_status: Status; note: string | null }

export class ApiError extends Error {
  constructor(message: string, readonly status = 0) { super(message); }
}

// Jeton de session. sessionStorage plutôt que localStorage : il disparaît à la fermeture de l'onglet,
// ce qui limite la durée d'exposition sur un poste partagé. Le serveur le refuse de toute façon après 2 h.
const TOKEN_KEY = 'reservations.token';

/** Stockage bloqué par le navigateur (mode strict, iframe) : on continue sans, le jeton vit alors seulement en mémoire. */
function safely<T>(fn: () => T, fallback: T): T {
  try { return fn(); } catch { return fallback; }
}

let token: string | null = safely(() => sessionStorage.getItem(TOKEN_KEY), null);
let onExpired: () => void = () => {};
safely(() => localStorage.removeItem('reservations.userId'), undefined); // reliquat de l'ancien choix de profil (avant T-15)

export const hasSession = () => token !== null;

/** Appelé quand le serveur refuse le jeton (expiré ou invalide) : l'interface revient à la connexion. Renvoie la désinscription. */
export function onSessionExpired(fn: () => void): () => void {
  onExpired = fn;
  return () => { if (onExpired === fn) onExpired = () => {}; };
}

function setToken(t: string | null) {
  token = t;
  safely(() => (t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY)), undefined);
}

async function send(path: string, init: RequestInit = {}): Promise<Response> {
  // Jeton ENVOYÉ, mémorisé : la réponse sera jugée par rapport à lui, pas au jeton courant (qui a pu changer entre-temps).
  const sent = token;
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: {
      ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(sent ? { authorization: `Bearer ${sent}` } : {}),
    },
  }).catch(() => { throw new ApiError('Le serveur ne répond pas. Vérifiez que l’API est lancée.'); });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: `Erreur ${res.status}` }));
    // Seul le refus du jeton EN COURS met fin à la session. Une réponse tardive d'une session déjà terminée
    // (déconnexion, ou autre compte connecté depuis) ne doit ni effacer le nouveau jeton ni afficher « session expirée ».
    // Plusieurs 401 simultanés : le premier efface le jeton, les suivants ne correspondent plus et ne font rien.
    if (res.status === 401 && sent !== null && sent === token) { setToken(null); onExpired(); }
    throw new ApiError(err.message ?? `Erreur ${res.status}`, res.status);
  }
  return res;
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await send(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  return res.json() as Promise<T>;
}

export async function login(loginName: string, password: string): Promise<User> {
  const r = await api<{ token: string; user: User }>('/auth/login', 'POST', { login: loginName, password });
  setToken(r.token);
  return r.user;
}

/** Jeton sans état côté serveur : se déconnecter, c'est l'oublier. Il resterait valable jusqu'à son expiration s'il avait été copié. */
export function logout() { setToken(null); }

export async function downloadCsv(): Promise<void> {
  const res = await send('/reservations/export.csv'); // en cas d'échec, le message du serveur est conservé
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: 'reservations.csv' });
  a.click();
  URL.revokeObjectURL(url);
}

export const STATUS_LABEL: Record<Status, string> = {
  pending: 'En attente', confirmed: 'Confirmée', rejected: 'Refusée', cancelled: 'Annulée',
};
export const ROLE_LABEL: Record<Role, string> = { student: 'Étudiant·e', teacher: 'Enseignant·e', manager: 'Gestionnaire' };
