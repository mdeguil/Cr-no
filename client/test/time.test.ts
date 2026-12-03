// Fuseau fixé AVANT toute création de date : les tests doivent donner le même résultat sur toutes les machines.
process.env.TZ = 'Europe/Paris';

import { describe, expect, it } from 'vitest';
import * as server from '../../server/src/domain/rules';
import {
  addMinutes, buildSlot, CANCEL_DEADLINE_MS, fmtDuration, localIso, MAX_DURATION_MS, overlaps, slotProblem,
} from '../src/time';

const H = 3600_000;
const NOW = Date.parse('2026-01-01T00:00:00Z');

describe('le fuseau de test est bien actif', () => {
  it('janvier à Paris = UTC+1', () => {
    expect(new Date('2026-01-15T12:00:00Z').getTimezoneOffset()).toBe(-60);
  });
});

describe('localIso : heure locale vers ISO avec le décalage du jour même', () => {
  it('+01:00 en hiver, +02:00 en été', () => {
    expect(localIso('2026-12-10', '09:00')).toBe('2026-12-10T09:00:00+01:00');
    expect(localIso('2026-07-10', '09:00')).toBe('2026-07-10T09:00:00+02:00');
  });
  it('addDays franchit le passage à l’heure d’été avec le bon décalage', () => {
    expect(localIso('2026-03-28', '12:00', 1)).toBe('2026-03-29T12:00:00+02:00');
    expect(localIso('2026-12-31', '23:00', 1)).toBe('2027-01-01T23:00:00+01:00');
  });
  it('heure inexistante (29/03/2026, 02:00 → 03:00) : décalée, et l’ISO décrit l’instant réel', () => {
    expect(localIso('2026-03-29', '02:30')).toBe('2026-03-29T03:30:00+02:00');
  });
});

describe('buildSlot', () => {
  it('fin avant début = le lendemain (à cheval sur minuit)', () => {
    const s = buildSlot('2026-12-10', '23:00', '01:00')!;
    expect(s.nextDay).toBe(true);
    expect(s.endIso).toBe('2026-12-11T01:00:00+01:00');
    expect(s.end - s.start).toBe(2 * H);
  });
  it('durée en temps réel le jour du changement d’heure : 01:00 → 04:00 = 2 h', () => {
    const s = buildSlot('2026-03-29', '01:00', '04:00')!;
    expect(s.end - s.start).toBe(2 * H);
    expect(s.shiftedStart || s.shiftedEnd).toBe(false);
  });
  it('signale une heure de début décalée', () => {
    expect(buildSlot('2026-03-29', '02:30', '05:00')!.shiftedStart).toBe(true);
  });
  it('saisie incomplète → null', () => {
    expect(buildSlot('', '09:00', '10:00')).toBeNull();
  });
});

describe('slotProblem : mêmes règles de forme que le serveur', () => {
  it('fin égale au début : refusé', () => {
    expect(slotProblem(buildSlot('2026-12-10', '09:00', '09:00')!, '09:00', NOW)).toMatch(/différente/);
  });
  it('bug trouvé en relecture : 02:30 → 03:00 le 29/03 dure -30 min et doit être refusé', () => {
    const s = buildSlot('2026-03-29', '02:30', '03:00')!;
    expect(s.end - s.start).toBe(-H / 2);
    expect(slotProblem(s, '02:30', NOW)).toMatch(/n’existe pas.*03:30/);
  });
  it('12 h pile acceptées, au-delà refusé', () => {
    expect(slotProblem(buildSlot('2026-12-10', '08:00', '20:00')!, '08:00', NOW)).toBeNull();
    expect(slotProblem(buildSlot('2026-12-10', '08:00', '20:15')!, '08:00', NOW)).toMatch(/12 h maximum/);
  });
  it('début dans le passé ou à l’instant même : refusé', () => {
    const s = buildSlot('2026-12-10', '09:00', '10:00')!;
    expect(slotProblem(s, '09:00', s.start)).toMatch(/passé/);
    expect(slotProblem(s, '09:00', s.start - 1)).toBeNull();
  });
});

describe('cohérence avec le serveur', () => {
  it('mêmes limites : annulation 24 h, durée 12 h', () => {
    expect(CANCEL_DEADLINE_MS).toBe(server.CANCEL_DEADLINE_MS);
    expect(MAX_DURATION_MS).toBe(server.MAX_DURATION_MS);
  });
  it('même chevauchement semi-ouvert [début, fin[', () => {
    const cases = [[8, 10, 10, 11], [10, 11, 8, 10], [8, 10, 9, 11], [8, 12, 9, 10], [8, 10, 8, 10], [8, 9, 10, 11]];
    for (const [a, b, c, d] of cases) {
      const x = { start: a! * H, end: b! * H }, y = { start: c! * H, end: d! * H };
      expect(overlaps(x, y)).toBe(server.overlaps(x, y));
    }
  });
});

describe('petits formats', () => {
  it('addMinutes passe minuit', () => {
    expect(addMinutes('23:30', 60)).toBe('00:30');
    expect(addMinutes('09:00', 180)).toBe('12:00');
  });
  it('fmtDuration', () => {
    expect(fmtDuration(45 * 60_000)).toBe('45 min');
    expect(fmtDuration(2 * H)).toBe('2 h');
    expect(fmtDuration(2.5 * H)).toBe('2 h 30');
  });
});
