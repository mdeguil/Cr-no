// Outils de dates côté interface. Le serveur reste l'autorité : ces calculs servent à prévenir l'utilisateur
// avant l'envoi (durée, lendemain, chevauchement), jamais à décider à sa place.

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * « 2026-12-10 » + « 09:00 » en heure locale → ISO avec le décalage de CE jour-là (+01:00 l'hiver, +02:00 l'été).
 * Une heure qui n'existe pas (02:30 le jour du passage à l'heure d'été) est décalée par le navigateur : on renvoie
 * l'heure réellement obtenue, donc l'instant envoyé est toujours celui affiché.
 */
export function localIso(date: string, time: string, addDays = 0): string {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const dt = new Date(y!, m! - 1, d! + addDays, hh, mm);
  const off = -dt.getTimezoneOffset();
  const abs = Math.abs(off);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}:00`
    + `${off >= 0 ? '+' : '-'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

export function todayDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number);
  const total = (((h! * 60 + m! + minutes) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/** Majuscule sur la première lettre seulement (la classe CSS capitalize en mettrait une à chaque mot). */
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const fmtDay = (ms: number) =>
  new Date(ms).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
export const fmtLongDay = (ms: number) =>
  cap(new Date(ms).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }));
export const fmtDayCap = (ms: number) => cap(fmtDay(ms));
export const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
export const fmtDateTime = (ms: number) => `${fmtDay(ms)} ${fmtTime(ms)}`;

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

/** « 09:00 → 11:00 », ou « 23:00 → ven. 11 déc. 01:00 » quand la fin tombe un autre jour. */
export function fmtHours(start: number, end: number): string {
  return `${fmtTime(start)} → ${sameDay(start, end) ? '' : fmtDay(end) + ' '}${fmtTime(end)}`;
}

export function fmtDuration(ms: number): string {
  const min = Math.round(ms / 60000);
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${pad(m)}`;
}

/** Même règle que le serveur : intervalles semi-ouverts [début, fin[. */
export const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) =>
  a.start < b.end && b.start < a.end;

export const CANCEL_DEADLINE_MS = 24 * 3600_000;
export const MAX_DURATION_MS = 12 * 3600_000;

export interface Slot {
  startIso: string; endIso: string; start: number; end: number;
  /** La fin saisie est avant le début : le créneau se termine le lendemain (passage de minuit). */
  nextDay: boolean;
  /** Heure saisie inexistante ce jour-là (passage à l'heure d'été) : le navigateur l'a décalée. */
  shiftedStart: boolean; shiftedEnd: boolean;
}

/** Créneau tel qu'il sera envoyé au serveur, à partir de la saisie (date, « HH:MM », « HH:MM »). */
export function buildSlot(date: string, start: string, end: string): Slot | null {
  if (!date || !start || !end) return null;
  const nextDay = end < start; // comparaison de textes « HH:MM » : fiable car toujours sur 2 chiffres
  const startIso = localIso(date, start);
  const endIso = localIso(date, end, nextDay ? 1 : 0);
  return {
    startIso, endIso, start: Date.parse(startIso), end: Date.parse(endIso), nextDay,
    shiftedStart: startIso.slice(11, 16) !== start,
    shiftedEnd: endIso.slice(11, 16) !== end,
  };
}

/**
 * Les mêmes règles de forme que validateSlot() côté serveur, formulées pour l'utilisateur.
 * Renvoie le message à afficher, ou null si le créneau est valide.
 */
export function slotProblem(slot: Slot, typedStart: string, now: number): string | null {
  if (slot.end <= slot.start) {
    return slot.shiftedStart
      ? `${typedStart} n’existe pas ce jour-là (passage à l’heure d’été) et devient ${slot.startIso.slice(11, 16)}. Choisissez une fin plus tardive.`
      : 'L’heure de fin doit être différente de l’heure de début.';
  }
  if (slot.start <= now) return 'Ce créneau commence dans le passé. Choisissez une date ou une heure à venir.';
  if (slot.end - slot.start > MAX_DURATION_MS) return `Ce créneau dure ${fmtDuration(slot.end - slot.start)} : 12 h maximum.`;
  return null;
}
