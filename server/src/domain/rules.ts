// Règles métier pures : aucune dépendance à la base ni à l'horloge système.
// Tous les instants sont des millisecondes UTC (Date.getTime()).

export type Role = 'student' | 'teacher' | 'manager';
export type Status = 'pending' | 'confirmed' | 'rejected' | 'cancelled';

export const QUOTAS: Record<Role, number> = { student: 2, teacher: 5, manager: 0 };
export const CANCEL_DEADLINE_MS = 24 * 60 * 60 * 1000;
export const MAX_DURATION_MS = 12 * 60 * 60 * 1000;

export class RuleError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 422,
  ) {
    super(message);
  }
}

/** Intervalles semi-ouverts [start, end[ : fin à 10h et début à 10h ne se chevauchent pas. */
export function overlaps(a: { start: number; end: number }, b: { start: number; end: number }): boolean {
  return a.start < b.end && b.start < a.end;
}

const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** Exige un décalage explicite (Z ou +02:00) : une heure locale sans zone est ambiguë (changement d'heure). */
export function parseInstant(value: unknown, field: string): number {
  if (typeof value !== 'string' || !ISO_WITH_OFFSET.test(value)) {
    throw new RuleError('invalid_date', `${field} doit être une date ISO 8601 avec fuseau (ex. 2026-12-10T09:00:00+01:00)`, 400);
  }
  const t = Date.parse(value);
  if (Number.isNaN(t)) throw new RuleError('invalid_date', `${field} n'est pas une date valide`, 400);
  return t;
}

export function validateSlot(start: number, end: number, now: number): void {
  if (end <= start) throw new RuleError('invalid_slot', 'La fin doit être strictement après le début');
  if (end - start > MAX_DURATION_MS) throw new RuleError('slot_too_long', 'Un créneau dure 12 h au maximum');
  if (start <= now) throw new RuleError('slot_in_past', 'Le créneau doit commencer dans le futur');
}

/** Annulation possible jusqu'à 24 h avant le début (24 h pile incluses). */
export function canCancel(start: number, now: number): boolean {
  return start - now >= CANCEL_DEADLINE_MS;
}

export function quotaFor(role: Role): number {
  return QUOTAS[role];
}

export function canRequest(role: Role): boolean {
  return role !== 'manager';
}
