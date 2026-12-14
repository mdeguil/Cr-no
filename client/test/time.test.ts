// Fuseau fixé AVANT toute création de date : les tests doivent donner le même résultat sur toutes les machines.
process.env.TZ = 'Europe/Paris';

import { describe, expect, it, vi } from 'vitest';
import * as server from '../../server/src/domain/rules';
import {
  addMinutes, buildSlot, CANCEL_DEADLINE_MS, fmtDateTime, fmtDay, fmtDayCap, fmtDuration, fmtHours, fmtLongDay,
  fmtTime, localIso, MAX_DURATION_MS, overlaps, slotProblem, todayDate,
} from '../src/time';

const H = 3600_000;
const NOW = Date.parse('2026-01-01T00:00:00Z');

/** Exécute fn dans un autre fuseau, puis remet Europe/Paris même si fn échoue. */
function inTimeZone(tz: string, fn: () => void) {
  process.env.TZ = tz;
  try { fn(); } finally { process.env.TZ = 'Europe/Paris'; }
}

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
  it('décalage négatif signé « - » (New York, UTC-5 en hiver)', () => {
    inTimeZone('America/New_York', () => {
      expect(localIso('2026-01-15', '09:00')).toBe('2026-01-15T09:00:00-05:00');
    });
  });
  it('décalage avec des minutes (Inde, UTC+5:30)', () => {
    inTimeZone('Asia/Kolkata', () => {
      expect(localIso('2026-01-15', '09:00')).toBe('2026-01-15T09:00:00+05:30');
    });
  });
  it('mois, jour, heure et minute sur deux chiffres', () => {
    expect(localIso('2026-02-03', '04:05')).toBe('2026-02-03T04:05:00+01:00');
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
  it('début ou fin manquant → null', () => {
    expect(buildSlot('2026-12-10', '', '10:00')).toBeNull();
    expect(buildSlot('2026-12-10', '09:00', '')).toBeNull();
  });
  it('créneau du même jour : pas de lendemain, ni d’heure décalée', () => {
    const s = buildSlot('2026-12-10', '09:00', '10:00')!;
    expect(s).toEqual({
      startIso: '2026-12-10T09:00:00+01:00', endIso: '2026-12-10T10:00:00+01:00',
      start: Date.parse('2026-12-10T08:00:00Z'), end: Date.parse('2026-12-10T09:00:00Z'),
      nextDay: false, shiftedStart: false, shiftedEnd: false,
    });
  });
  it('signale une heure de fin décalée (02:30 le 29/03 devient 03:30)', () => {
    const s = buildSlot('2026-03-29', '01:00', '02:30')!;
    expect(s.shiftedEnd).toBe(true);
    expect(s.shiftedStart).toBe(false);
    expect(s.endIso).toBe('2026-03-29T03:30:00+02:00');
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

describe('todayDate', () => {
  it('date locale du jour, sur deux chiffres', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.parse('2026-02-03T10:00:00+01:00'));
      expect(todayDate()).toBe('2026-02-03');
    } finally { vi.useRealTimers(); }
  });
  it('date locale et non UTC : 00:30 à Paris le 1er janvier, encore le 31 décembre en UTC', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.parse('2026-12-31T23:30:00Z'));
      expect(todayDate()).toBe('2027-01-01');
    } finally { vi.useRealTimers(); }
  });
});

describe('addMinutes', () => {
  it('reste sur deux chiffres', () => {
    expect(addMinutes('08:55', 10)).toBe('09:05');
  });
  it('minutes négatives : recule en passant minuit', () => {
    expect(addMinutes('00:15', -30)).toBe('23:45');
  });
  it('plus d’une journée : ne garde que l’heure', () => {
    expect(addMinutes('10:00', 1440 + 60)).toBe('11:00');
    expect(addMinutes('10:00', -1440 - 60)).toBe('09:00');
  });
});

describe('fmtDuration', () => {
  it('zéro : « 0 min »', () => {
    expect(fmtDuration(0)).toBe('0 min');
  });
  it('minutes sur deux chiffres après les heures', () => {
    expect(fmtDuration(H + 5 * 60_000)).toBe('1 h 05');
  });
  it('arrondi à la minute la plus proche', () => {
    expect(fmtDuration(29_000)).toBe('0 min');
    expect(fmtDuration(30_000)).toBe('1 min');
    expect(fmtDuration(59 * 60_000 + 30_000)).toBe('1 h');
  });
});

// Le 11/12/2026 est un vendredi. 09:05 à Paris = 08:05 UTC.
const FRI_0905 = Date.parse('2026-12-11T09:05:00+01:00');

describe('fmtDay', () => {
  it('jour court en français, sans majuscule', () => {
    expect(fmtDay(FRI_0905)).toBe('ven. 11 déc.');
  });
});

describe('fmtDayCap', () => {
  it('majuscule sur la première lettre seulement', () => {
    expect(fmtDayCap(FRI_0905)).toBe('Ven. 11 déc.');
  });
});

describe('fmtLongDay', () => {
  it('jour long, majuscule sur la première lettre seulement (pas « Décembre »)', () => {
    expect(fmtLongDay(FRI_0905)).toBe('Vendredi 11 décembre');
  });
});

describe('fmtTime', () => {
  it('heure locale sur deux chiffres', () => {
    expect(fmtTime(FRI_0905)).toBe('09:05');
  });
  it('minuit affiché « 00:00 »', () => {
    expect(fmtTime(Date.parse('2026-12-11T00:00:00+01:00'))).toBe('00:00');
  });
});

describe('fmtDateTime', () => {
  it('jour court puis heure', () => {
    expect(fmtDateTime(FRI_0905)).toBe('ven. 11 déc. 09:05');
  });
});

describe('fmtHours', () => {
  it('même jour : seulement les heures', () => {
    expect(fmtHours(Date.parse('2026-12-11T09:00:00+01:00'), Date.parse('2026-12-11T11:00:00+01:00')))
      .toBe('09:00 → 11:00');
  });
  it('fin le lendemain : le jour de fin est affiché', () => {
    expect(fmtHours(Date.parse('2026-12-11T23:00:00+01:00'), Date.parse('2026-12-12T01:00:00+01:00')))
      .toBe('23:00 → sam. 12 déc. 01:00');
  });
  it('le jour compare les dates locales, pas UTC : 00:30 → 01:30 reste le même jour', () => {
    expect(fmtHours(Date.parse('2026-12-11T00:30:00+01:00'), Date.parse('2026-12-11T01:30:00+01:00')))
      .toBe('00:30 → 01:30');
  });
});
