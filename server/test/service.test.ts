import { beforeEach, describe, expect, it } from 'vitest';
import { openDb, seed, type Db } from '../src/db.js';
import { Service } from '../src/service.js';
import { RuleError } from '../src/domain/rules.js';

const H = 3600_000;
const NOW = Date.parse('2026-12-01T08:00:00Z');
const D = (day: number, hour: number) => Date.parse(`2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00Z`);
// seed : 1 Alice(étudiant) 2 Bob(étudiant) 3 Martin(enseignant) 4 Durand(gestionnaire)
// ressources : 1 A101 (auto) 2 TP Réseau (validation, enseignants) 3 Amphi (validation) 4 Vidéoprojecteur (auto)
const ALICE = 1, BOB = 2, MARTIN = 3, DURAND = 4;
const A101 = 1, TP = 2, AMPHI = 3, VIDEO = 4;

let db: Db;
let now: number;
let svc: Service;
beforeEach(() => {
  db = openDb();
  seed(db);
  now = NOW;
  svc = new Service(db, () => now);
});
const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as RuleError).code; } return null; };

describe('chevauchement', () => {
  it('refuse deux réservations qui se chevauchent sur la même ressource', () => {
    svc.request(ALICE, A101, D(10, 9), D(10, 11));
    expect(code(() => svc.request(BOB, A101, D(10, 10), D(10, 12)))).toBe('overlap');
  });
  it('accepte bout à bout (fin 10h / début 10h)', () => {
    svc.request(ALICE, A101, D(10, 8), D(10, 10));
    expect(svc.request(BOB, A101, D(10, 10), D(10, 12)).status).toBe('confirmed');
  });
  it('autorise le même créneau sur une autre ressource', () => {
    svc.request(ALICE, A101, D(10, 9), D(10, 11));
    expect(svc.request(BOB, VIDEO, D(10, 9), D(10, 11)).status).toBe('confirmed');
  });
  it('une demande en attente bloque le créneau, une annulée le libère', () => {
    const p = svc.request(MARTIN, TP, D(10, 9), D(10, 11));
    expect(p.status).toBe('pending');
    expect(code(() => svc.request(MARTIN, TP, D(10, 10), D(10, 12)))).toBe('overlap');
    svc.cancel(MARTIN, p.id);
    expect(svc.request(MARTIN, TP, D(10, 10), D(10, 12)).status).toBe('pending');
  });
  it('une demande refusée libère le créneau', () => {
    const p = svc.request(ALICE, AMPHI, D(10, 9), D(10, 11));
    svc.reject(DURAND, p.id);
    expect(svc.request(BOB, AMPHI, D(10, 9), D(10, 11)).status).toBe('pending');
  });
  it('deux demandes simultanées (deux connexions, même fichier) : une seule gagne', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(`${tmpdir()}/resa-`);
    const file = `${dir}/t.db`;
    const d1 = openDb(file); seed(d1);
    const d2 = openDb(file);
    const s1 = new Service(d1, () => now), s2 = new Service(d2, () => now);
    const results = [code(() => s1.request(ALICE, A101, D(10, 9), D(10, 10))), code(() => s2.request(BOB, A101, D(10, 9), D(10, 10)))];
    expect(results.filter((r) => r === null)).toHaveLength(1);
    expect(results).toContain('overlap');
    d1.close(); d2.close(); rmSync(dir, { recursive: true, force: true });
  });
});

describe('créneaux invalides', () => {
  it('durée nulle ou négative', () => {
    expect(code(() => svc.request(ALICE, A101, D(10, 9), D(10, 9)))).toBe('invalid_slot');
    expect(code(() => svc.request(ALICE, A101, D(10, 10), D(10, 9)))).toBe('invalid_slot');
  });
  it('à cheval sur minuit accepté et bloque les deux jours', () => {
    svc.request(ALICE, A101, D(10, 23), D(11, 1));
    expect(code(() => svc.request(BOB, A101, D(11, 0), D(11, 2)))).toBe('overlap');
    expect(svc.request(BOB, A101, D(11, 1), D(11, 2)).status).toBe('confirmed');
  });
  it('changement d\'heure : 01:30+01:00 -> 03:00+02:00 le 29/03/2026 ne dure que 30 min réelles', () => {
    now = Date.parse('2026-03-01T00:00:00Z');
    const r1 = svc.request(ALICE, A101, Date.parse('2026-03-29T01:30:00+01:00'), Date.parse('2026-03-29T03:00:00+02:00'));
    expect(r1.end_ms - r1.start_ms).toBe(H / 2); // 00:30Z -> 01:00Z
    // 01:45+01:00 = 00:45Z : dans le créneau
    expect(code(() => svc.request(BOB, A101, Date.parse('2026-03-29T01:45:00+01:00'), Date.parse('2026-03-29T03:30:00+02:00')))).toBe('overlap');
    // 03:00+02:00 = 01:00Z : bout à bout
    expect(svc.request(BOB, A101, Date.parse('2026-03-29T03:00:00+02:00'), Date.parse('2026-03-29T04:00:00+02:00')).status).toBe('confirmed');
  });
  it('passé refusé', () => {
    expect(code(() => svc.request(ALICE, A101, NOW - H, NOW + H))).toBe('slot_in_past');
  });
});

describe('rôles et ressources', () => {
  it('salle de TP réservée aux enseignants', () => {
    expect(code(() => svc.request(ALICE, TP, D(10, 9), D(10, 10)))).toBe('forbidden');
    expect(svc.request(MARTIN, TP, D(10, 9), D(10, 10)).status).toBe('pending');
  });
  it('le gestionnaire ne réserve pas', () => {
    expect(code(() => svc.request(DURAND, A101, D(10, 9), D(10, 10)))).toBe('forbidden');
  });
  it('validation : approve/reject seulement par gestionnaire et seulement sur pending', () => {
    const p = svc.request(ALICE, AMPHI, D(10, 9), D(10, 10));
    expect(code(() => svc.approve(ALICE, p.id))).toBe('forbidden');
    expect(svc.approve(DURAND, p.id).status).toBe('confirmed');
    expect(code(() => svc.reject(DURAND, p.id))).toBe('bad_state');
    expect(code(() => svc.approve(DURAND, 999))).toBe('unknown_reservation');
  });
  it('un étudiant ne voit que ses réservations, le gestionnaire voit tout', () => {
    svc.request(ALICE, A101, D(10, 9), D(10, 10));
    svc.request(BOB, A101, D(10, 10), D(10, 11));
    expect(svc.listReservations(ALICE)).toHaveLength(1);
    expect(svc.listReservations(DURAND)).toHaveLength(2);
  });
  it('seul le gestionnaire gère les ressources et consulte l\'historique', () => {
    const body = { name: 'Salle B', kind: 'room' as const, requires_validation: false, teacher_only: false };
    expect(code(() => svc.createResource(ALICE, body))).toBe('forbidden');
    expect(svc.createResource(DURAND, body).name).toBe('Salle B');
    expect(code(() => svc.createResource(DURAND, body))).toBe('duplicate_resource');
    expect(code(() => svc.history(MARTIN))).toBe('forbidden');
  });
});

describe('quotas', () => {
  it('étudiant : 2 actives max ; la 3e est refusée', () => {
    svc.request(ALICE, A101, D(10, 9), D(10, 10));
    svc.request(ALICE, A101, D(11, 9), D(11, 10));
    expect(code(() => svc.request(ALICE, A101, D(12, 9), D(12, 10)))).toBe('quota_exceeded');
  });
  it('annuler libère le quota ; une réservation terminée ne compte plus', () => {
    const a = svc.request(ALICE, A101, D(10, 9), D(10, 10));
    svc.request(ALICE, A101, D(11, 9), D(11, 10));
    svc.cancel(ALICE, a.id);
    svc.request(ALICE, A101, D(12, 9), D(12, 10));
    now = D(12, 11); // les 3 sont passées/actives : seule la dernière est finie aussi
    expect(svc.request(ALICE, A101, D(20, 9), D(20, 10)).status).toBe('confirmed');
  });
  it('un refus libère le quota', () => {
    const a = svc.request(ALICE, AMPHI, D(10, 9), D(10, 10));
    svc.request(ALICE, A101, D(11, 9), D(11, 10));
    svc.reject(DURAND, a.id);
    expect(svc.request(ALICE, A101, D(12, 9), D(12, 10)).status).toBe('confirmed');
  });
  it('enseignant : 5 max', () => {
    for (let i = 0; i < 5; i++) svc.request(MARTIN, A101, D(10 + i, 9), D(10 + i, 10));
    expect(code(() => svc.request(MARTIN, A101, D(20, 9), D(20, 10)))).toBe('quota_exceeded');
  });
  it('changement de rôle : quota recalculé sur le rôle courant, réservations existantes conservées', () => {
    for (let i = 0; i < 3; i++) svc.request(MARTIN, A101, D(10 + i, 9), D(10 + i, 10));
    svc.setUserRole(DURAND, MARTIN, 'student'); // rétrogradé avec 3 actives (> 2)
    expect(svc.listReservations(MARTIN)).toHaveLength(3);
    expect(code(() => svc.request(MARTIN, A101, D(20, 9), D(20, 10)))).toBe('quota_exceeded');
    expect(code(() => svc.request(MARTIN, TP, D(21, 9), D(21, 10)))).toBe('forbidden');
    svc.setUserRole(DURAND, ALICE, 'teacher');
    expect(svc.request(ALICE, TP, D(21, 9), D(21, 10)).status).toBe('pending');
  });
});

describe('annulation', () => {
  it('possible à 24 h pile du début, refusée après', () => {
    const r = svc.request(ALICE, A101, D(10, 9), D(10, 10));
    now = D(10, 9) - 24 * H + 1;
    expect(code(() => svc.cancel(ALICE, r.id))).toBe('too_late');
    now = D(10, 9) - 24 * H;
    expect(svc.cancel(ALICE, r.id).status).toBe('cancelled');
  });
  it('refusée pour une réservation d\'autrui, ou déjà annulée', () => {
    const r = svc.request(ALICE, A101, D(10, 9), D(10, 10));
    expect(code(() => svc.cancel(BOB, r.id))).toBe('forbidden');
    svc.cancel(ALICE, r.id);
    expect(code(() => svc.cancel(ALICE, r.id))).toBe('bad_state');
  });
});

describe('historique immuable', () => {
  it('trace demande, validation automatique, validation, refus, annulation', () => {
    const auto = svc.request(ALICE, A101, D(10, 9), D(10, 10));
    svc.cancel(ALICE, auto.id);
    const p = svc.request(BOB, AMPHI, D(10, 9), D(10, 10));
    svc.approve(DURAND, p.id);
    const q = svc.request(BOB, VIDEO, D(11, 9), D(11, 10));
    const h = svc.history(DURAND) as { reservation_id: number; from_status: string | null; to_status: string; actor_role: string }[];
    expect(h.filter((x) => x.reservation_id === auto.id).map((x) => x.to_status)).toEqual(['pending', 'confirmed', 'cancelled']);
    expect(h.filter((x) => x.reservation_id === auto.id)[1]!.actor_role).toBe('system');
    expect(h.filter((x) => x.reservation_id === p.id).map((x) => x.to_status)).toEqual(['pending', 'confirmed']);
    expect(q.status).toBe('confirmed');
  });
  it('un refus est tracé', () => {
    const p = svc.request(ALICE, AMPHI, D(10, 9), D(10, 10));
    svc.reject(DURAND, p.id, 'Salle en travaux');
    const h = svc.history(DURAND) as { to_status: string; note: string }[];
    expect(h.at(-1)).toMatchObject({ to_status: 'rejected', note: 'Salle en travaux' });
  });
  it('la base refuse UPDATE et DELETE sur l\'historique', () => {
    svc.request(ALICE, A101, D(10, 9), D(10, 10));
    expect(() => db.exec("UPDATE history SET note = 'x'")).toThrow(/immutable/);
    expect(() => db.exec('DELETE FROM history')).toThrow(/immutable/);
  });
  it('une transition refusée n\'écrit rien (rollback)', () => {
    svc.request(ALICE, A101, D(10, 9), D(10, 11));
    const before = (svc.history(DURAND) as unknown[]).length;
    expect(code(() => svc.request(BOB, A101, D(10, 10), D(10, 12)))).toBe('overlap');
    expect((svc.history(DURAND) as unknown[]).length).toBe(before);
  });
});

describe('export CSV', () => {
  it('contient l\'en-tête et neutralise les formules', () => {
    svc.request(ALICE, A101, D(10, 9), D(10, 10));
    svc.createResource(DURAND, { name: '=CMD()', kind: 'room', requires_validation: false, teacher_only: false });
    svc.request(BOB, 5, D(10, 9), D(10, 10));
    const csv = svc.exportCsv(DURAND);
    expect(csv.split('\n')[0]).toBe('id,ressource,utilisateur,debut_utc,fin_utc,statut');
    expect(csv).toContain("'=CMD()");
    expect(csv).toContain('2026-12-10T09:00:00.000Z');
  });
});

describe('corrections issues de la relecture (T-09)', () => {
  it('changement de rôle : 403 hors gestionnaire, 409 sur son propre rôle, 400 rôle inconnu', () => {
    expect(code(() => svc.setUserRole(ALICE, BOB, 'teacher'))).toBe('forbidden');
    expect(code(() => svc.setUserRole(DURAND, DURAND, 'student'))).toBe('own_role');
    expect(code(() => svc.setUserRole(DURAND, ALICE, 'admin' as never))).toBe('invalid_role');
    expect(svc.getUser(DURAND).role).toBe('manager');
  });
  it('il reste toujours au moins un gestionnaire', () => {
    svc.setUserRole(DURAND, BOB, 'manager');
    svc.setUserRole(BOB, DURAND, 'student'); // Bob rétrograde Durand
    expect(code(() => svc.setUserRole(BOB, BOB, 'student'))).toBe('own_role');
    expect(svc.listUsers(BOB).filter((u) => u.role === 'manager')).toHaveLength(1);
  });
  it('createResource : une erreur SQL autre que UNIQUE remonte telle quelle, sans devenir une erreur métier', () => {
    // Sans la table resources, l'INSERT échoue avec « no such table » (pas une violation UNIQUE).
    db.exec('DROP TABLE reservations; DROP TABLE history; DROP TABLE resources');
    let error: unknown = null;
    try {
      svc.createResource(DURAND, { name: 'X', kind: 'room', requires_validation: false, teacher_only: false });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(Error); // une erreur est bien levée
    expect(error).not.toBeInstanceOf(RuleError); // et elle n'a pas été déguisée en erreur métier
    expect((error as Error).message).toMatch(/no such table/);
  });
  it('une demande en attente dont le créneau a commencé ne peut plus être validée, mais peut être refusée', () => {
    const p = svc.request(ALICE, AMPHI, D(10, 9), D(10, 10));
    const q = svc.request(BOB, AMPHI, D(11, 9), D(11, 10));
    now = D(10, 9);
    expect(code(() => svc.approve(DURAND, p.id))).toBe('slot_started');
    expect(svc.reject(DURAND, p.id, 'Trop tard').status).toBe('rejected');
    expect(svc.approve(DURAND, q.id).status).toBe('confirmed');
  });
});

describe('lecture pour l\'interface (T-11)', () => {
  it('me : quota du rôle et réservations actives (annulées et terminées exclues)', () => {
    expect(svc.me(ALICE)).toMatchObject({ quota: 2, active: 0, user: { role: 'student' } });
    const a = svc.request(ALICE, A101, D(10, 9), D(10, 10));
    svc.request(ALICE, A101, D(11, 9), D(11, 10));
    expect(svc.me(ALICE).active).toBe(2);
    svc.cancel(ALICE, a.id);
    expect(svc.me(ALICE).active).toBe(1);
    now = D(11, 10);
    expect(svc.me(ALICE).active).toBe(0);
    expect(svc.me(MARTIN).quota).toBe(5);
  });
  it('busySlots : créneaux actifs qui touchent la fenêtre, sans identité des autres', () => {
    svc.request(ALICE, A101, D(10, 23), D(11, 1)); // à cheval sur minuit
    svc.request(BOB, A101, D(11, 9), D(11, 10));
    const c = svc.request(BOB, A101, D(11, 14), D(11, 15));
    svc.cancel(BOB, c.id);
    const busy = svc.busySlots(ALICE, A101, D(11, 0), D(12, 0));
    expect(busy).toEqual([
      { start_ms: D(10, 23), end_ms: D(11, 1), status: 'confirmed', mine: true },
      { start_ms: D(11, 9), end_ms: D(11, 10), status: 'confirmed', mine: false },
    ]);
    expect(Object.keys(busy[1]!)).not.toContain('user_id');
  });
  it('busySlots : fenêtre bout à bout exclue, fenêtre invalide ou trop longue refusée', () => {
    svc.request(ALICE, A101, D(10, 9), D(10, 10));
    expect(svc.busySlots(BOB, A101, D(10, 10), D(10, 12))).toEqual([]);
    expect(code(() => svc.busySlots(BOB, A101, D(10, 12), D(10, 10)))).toBe('invalid_slot');
    expect(code(() => svc.busySlots(BOB, A101, D(1, 0), D(10, 0)))).toBe('window_too_long');
    expect(code(() => svc.busySlots(BOB, 999, D(10, 0), D(11, 0)))).toBe('unknown_resource');
  });
});

describe('motif de refus visible par le demandeur (T-23)', () => {
  const mine = (userId: number, id: number) => svc.listReservations(userId).find((r) => r.id === id)!;

  it('le demandeur voit le motif donné par le gestionnaire', () => {
    const p = svc.request(ALICE, AMPHI, D(10, 9), D(10, 10));
    expect(svc.reject(DURAND, p.id, 'Salle en travaux').reason).toBe('Salle en travaux');
    expect(mine(ALICE, p.id)).toMatchObject({ status: 'rejected', reason: 'Salle en travaux' });
  });
  it('le gestionnaire voit aussi le motif dans la liste complète', () => {
    const p = svc.request(ALICE, AMPHI, D(10, 9), D(10, 10));
    svc.reject(DURAND, p.id, 'Examen ce jour-là');
    expect(mine(DURAND, p.id).reason).toBe('Examen ce jour-là');
  });
  it('motif retiré des espaces autour', () => {
    const p = svc.request(ALICE, AMPHI, D(10, 9), D(10, 10));
    svc.reject(DURAND, p.id, '  Salle en travaux  ');
    expect(mine(ALICE, p.id).reason).toBe('Salle en travaux');
  });
  it('refus sans motif (absent, vide ou blanc) : reason null, et l’historique garde « Refus »', () => {
    for (const given of [undefined, '', '   ']) {
      const p = svc.request(ALICE, AMPHI, D(10, 9), D(10, 10));
      svc.reject(DURAND, p.id, given);
      expect(mine(ALICE, p.id).reason).toBeNull();
      const h = svc.history(DURAND) as { reservation_id: number; to_status: string; note: string }[];
      expect(h.filter((x) => x.reservation_id === p.id).at(-1)).toMatchObject({ to_status: 'rejected', note: 'Refus' });
    }
  });
  it('une réservation qui n’est pas refusée n’a pas de motif', () => {
    const pending = svc.request(ALICE, AMPHI, D(10, 9), D(10, 10));
    const confirmed = svc.request(BOB, A101, D(10, 9), D(10, 10));
    const approved = svc.request(MARTIN, TP, D(10, 9), D(10, 10));
    svc.approve(DURAND, approved.id);
    const cancelled = svc.request(MARTIN, A101, D(11, 9), D(11, 10));
    svc.cancel(MARTIN, cancelled.id);
    for (const r of [pending, confirmed, approved, cancelled]) expect(mine(DURAND, r.id).reason).toBeNull();
  });
  it('le motif ne fuit pas dans les créneaux occupés montrés aux autres', () => {
    const p = svc.request(ALICE, AMPHI, D(10, 9), D(10, 10));
    svc.reject(DURAND, p.id, 'Confidentiel');
    svc.request(BOB, AMPHI, D(10, 11), D(10, 12));
    expect(JSON.stringify(svc.busySlots(BOB, AMPHI, D(10, 0), D(11, 0)))).not.toContain('Confidentiel');
  });
});
