import { describe, expect, it } from 'vitest';
import { canCancel, canRequest, overlaps, parseInstant, quotaFor, validateSlot, RuleError } from '../src/domain/rules.js';

const H = 3600_000;
const t = (s: string) => Date.parse(s);

describe('overlaps', () => {
  it('fin à 10h et début à 10h ne se chevauchent pas', () => {
    expect(overlaps({ start: 8 * H, end: 10 * H }, { start: 10 * H, end: 11 * H })).toBe(false);
    expect(overlaps({ start: 10 * H, end: 11 * H }, { start: 8 * H, end: 10 * H })).toBe(false);
  });
  it('détecte chevauchement partiel, inclusion et égalité', () => {
    expect(overlaps({ start: 8 * H, end: 10 * H }, { start: 9 * H, end: 11 * H })).toBe(true);
    expect(overlaps({ start: 8 * H, end: 12 * H }, { start: 9 * H, end: 10 * H })).toBe(true);
    expect(overlaps({ start: 8 * H, end: 10 * H }, { start: 8 * H, end: 10 * H })).toBe(true);
  });
});

describe('validateSlot', () => {
  const now = t('2026-12-01T00:00:00Z');
  it('refuse durée nulle ou négative', () => {
    expect(() => validateSlot(now + H, now + H, now)).toThrow(RuleError);
    expect(() => validateSlot(now + 2 * H, now + H, now)).toThrow(RuleError);
  });
  it('refuse un créneau dans le passé ou commençant maintenant', () => {
    expect(() => validateSlot(now - H, now + H, now)).toThrow(RuleError);
    expect(() => validateSlot(now, now + H, now)).toThrow(RuleError);
  });
  it('refuse plus de 12 h, accepte 12 h pile', () => {
    expect(() => validateSlot(now + H, now + 13 * H + 1, now)).toThrow(RuleError);
    expect(() => validateSlot(now + H, now + 13 * H, now)).not.toThrow();
  });
  it('accepte un créneau à cheval sur minuit', () => {
    const s = t('2026-12-10T23:00:00Z');
    expect(() => validateSlot(s, s + 2 * H, now)).not.toThrow();
  });
});

describe('canCancel', () => {
  const start = t('2026-12-10T10:00:00Z');
  it('possible à 24 h pile, impossible 1 ms après', () => {
    expect(canCancel(start, start - 24 * H)).toBe(true);
    expect(canCancel(start, start - 24 * H + 1)).toBe(false);
  });
});

describe('parseInstant', () => {
  it('exige un fuseau explicite', () => {
    expect(() => parseInstant('2026-12-10T09:00:00', 'start')).toThrow(RuleError);
    expect(() => parseInstant('2026-12-10', 'start')).toThrow(RuleError);
    expect(() => parseInstant(42, 'start')).toThrow(RuleError);
    expect(() => parseInstant('2026-13-40T09:00:00Z', 'start')).toThrow(RuleError);
  });
  it('accepte Z et décalages ; deux écritures du même instant sont égales', () => {
    expect(parseInstant('2026-12-10T09:00:00+01:00', 's')).toBe(parseInstant('2026-12-10T08:00:00Z', 's'));
  });
  it('changement d\'heure : 02:30 le 29/03/2026 à Paris est décrit sans ambiguïté par son décalage', () => {
    // 02:00 -> 03:00 ce jour-là : 01:30+01:00 et 03:30+02:00 sont séparés d'1 h réelle
    const a = parseInstant('2026-03-29T01:30:00+01:00', 'a');
    const b = parseInstant('2026-03-29T03:30:00+02:00', 'b');
    expect(b - a).toBe(H);
  });
});

// T-20 : ces deux règles n'étaient vérifiées qu'à travers le service ; le quota 0 du gestionnaire ne l'était nulle part.
describe('quotaFor', () => {
  it('étudiant : 2 réservations actives au plus', () => {
    expect(quotaFor('student')).toBe(2);
  });
  it('enseignant : 5 réservations actives au plus', () => {
    expect(quotaFor('teacher')).toBe(5);
  });
  it('gestionnaire : 0, il ne réserve pas', () => {
    expect(quotaFor('manager')).toBe(0);
  });
});

describe('canRequest', () => {
  it('étudiant et enseignant peuvent demander une réservation', () => {
    expect(canRequest('student')).toBe(true);
    expect(canRequest('teacher')).toBe(true);
  });
  it('le gestionnaire ne peut pas : il valide', () => {
    expect(canRequest('manager')).toBe(false);
  });
});
