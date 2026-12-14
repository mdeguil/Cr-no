import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth.js';
import { DEMO_ACCOUNTS, ensureDemoAccounts, openDb, seed } from '../src/db.js';
import { Service } from '../src/service.js';

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
/** Jetons des comptes de démo, indexés par id (1 Alice, 2 Bob, 3 Martin, 4 Durand). */
const tokens = new Map<number, string>();

const call = (path: string, user: number | null, method = 'GET', body?: unknown) =>
  fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(user ? { authorization: `Bearer ${tokens.get(user)}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });

beforeAll(async () => {
  const db = openDb(); seed(db); ensureDemoAccounts(db, hashPassword);
  const secret = new TextEncoder().encode('cle-de-test-uniquement-pour-vitest-0123456789');
  const now = () => Date.parse('2026-12-01T08:00:00Z'); // même horloge figée pour le service et les jetons
  server = createApp(new Service(db, now), { secret, now }).listen(0);
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  for (const a of DEMO_ACCOUNTS) {
    const r = await (await fetch(base + '/api/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: a.login, password: a.password }),
    })).json();
    tokens.set(r.user.id, r.token);
  }
});
afterAll(() => { server.close(); });

describe('API', () => {
  it('crée une réservation (201) puis refuse le chevauchement (409)', async () => {
    const b = { resourceId: 1, start: '2026-12-10T09:00:00+01:00', end: '2026-12-10T10:00:00+01:00' };
    expect((await call('/api/reservations', 1, 'POST', b)).status).toBe(201);
    const r = await call('/api/reservations', 2, 'POST', b);
    expect(r.status).toBe(409);
    expect((await r.json()).error).toBe('overlap');
  });
  it('400 sur date sans fuseau, id invalide, JSON invalide', async () => {
    expect((await call('/api/reservations', 1, 'POST', { resourceId: 1, start: '2026-12-10T09:00', end: '2026-12-10T10:00' })).status).toBe(400);
    expect((await call('/api/reservations', 1, 'POST', { resourceId: 'x', start: 'a', end: 'b' })).status).toBe(400);
    const bad = await fetch(base + '/api/reservations', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tokens.get(1)}` }, body: '{oops',
    });
    expect(bad.status).toBe(400);
  });
  // Avant T-14 : « 400 sans X-User-Id, 401 utilisateur inconnu ». L'en-tête X-User-Id n'existe plus :
  // sans jeton c'est désormais 401 (non authentifié). Le cas « utilisateur inconnu » est couvert dans auth.test.ts.
  it('401 sans jeton, 403 historique pour un étudiant', async () => {
    expect((await call('/api/reservations', null)).status).toBe(401);
    expect((await call('/api/history', 1)).status).toBe(403);
    expect((await call('/api/history', 4)).status).toBe(200);
  });
  it('changement de rôle : 400 rôle inconnu, 409 sur soi-même', async () => {
    expect((await call('/api/users/1/role', 4, 'PUT', { role: 'admin' })).status).toBe(400);
    expect((await call('/api/users/1/role', 4, 'PUT', {})).status).toBe(400);
    expect((await call('/api/users/4/role', 4, 'PUT', { role: 'student' })).status).toBe(409);
  });
  it('export CSV au format text/csv', async () => {
    const r = await call('/api/reservations/export.csv', 4);
    expect(r.headers.get('content-type')).toContain('text/csv');
    expect(await r.text()).toContain('id,ressource');
  });
});

// T-19 : l'ancien test « GET /api/me et /api/resources/:id/busy » comptait sur la réservation créée par le premier
// test du fichier : il échouait dès que l'ordre changeait (--sequence.shuffle.tests --sequence.seed=8).
// Chaque test ci-dessous prépare ses propres données.
describe('GET /api/me', () => {
  it('profil, quota du rôle et réservations actives, sans le hash du mot de passe', async () => {
    // Mme Martin ne réserve dans aucun autre test de ce fichier : le résultat ne dépend pas de l'ordre.
    const r = await call('/api/me', 3);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({
      user: { id: 3, name: 'Mme Martin (enseignante)', role: 'teacher', login: 'martin' }, quota: 5, active: 0,
    });
  });
  it('« active » augmente de 1 après une réservation créée', async () => {
    // On compare avant et après : le nombre de départ peut varier selon les tests déjà passés, pas l'écart.
    // Salle A101 (id 1) le 14/12 : ni la ressource ni le jour des autres tests de Bob.
    const before = (await (await call('/api/me', 2)).json()).active;
    const slot = { resourceId: 1, start: '2026-12-14T10:00:00+01:00', end: '2026-12-14T11:00:00+01:00' };
    expect((await call('/api/reservations', 2, 'POST', slot)).status).toBe(201);
    expect((await (await call('/api/me', 2)).json()).active).toBe(before + 1);
  });
});

describe('GET /api/resources/:id/busy', () => {
  // Vidéoprojecteur (id 4) le 12/12 : ni la ressource ni le jour des autres tests.
  const day = 'from=2026-12-12T00:00:00%2B01:00&to=2026-12-13T00:00:00%2B01:00';

  it('montre le créneau d’autrui sans son identité, et le sien marqué « mine »', async () => {
    const slot = { resourceId: 4, start: '2026-12-12T09:00:00+01:00', end: '2026-12-12T10:00:00+01:00' };
    expect((await call('/api/reservations', 1, 'POST', slot)).status).toBe(201);
    const span = { start_ms: Date.parse(slot.start), end_ms: Date.parse(slot.end), status: 'confirmed' };
    // toEqual exact : aucun champ en plus (ni user_id, ni nom) ne doit fuiter vers les autres utilisateurs.
    expect(await (await call(`/api/resources/4/busy?${day}`, 2)).json()).toEqual([{ ...span, mine: false }]);
    expect(await (await call(`/api/resources/4/busy?${day}`, 1)).json()).toEqual([{ ...span, mine: true }]);
  });
  it('dates sans fuseau ou invalides : 400 invalid_date', async () => {
    const r = await call('/api/resources/4/busy?from=2026-12-12&to=x', 2);
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe('invalid_date');
  });
  it('id non numérique : 400 invalid_input ; ressource inconnue : 404 unknown_resource', async () => {
    const bad = await call(`/api/resources/abc/busy?${day}`, 2);
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe('invalid_input');
    const unknown = await call(`/api/resources/999/busy?${day}`, 2);
    expect(unknown.status).toBe(404);
    expect((await unknown.json()).error).toBe('unknown_resource');
  });
});

describe('POST /api/reservations/:id/reject', () => {
  // T-23. Amphi 1 (id 3, sur validation) le 15/12 : ni la ressource ni le jour des autres tests.
  // Bob : une demande refusée ne compte pas dans son quota, les autres tests de Bob ne sont pas gênés.
  const request = async (hour: string) => {
    const slot = { resourceId: 3, start: `2026-12-15T${hour}:00+01:00`, end: `2026-12-15T${hour.slice(0, 2)}:30:00+01:00` };
    const r = await call('/api/reservations', 2, 'POST', slot);
    expect(r.status).toBe(201);
    return (await r.json()).id as number;
  };
  const listed = async (id: number) =>
    ((await (await call('/api/reservations', 2)).json()) as { id: number; reason: string | null }[]).find((r) => r.id === id);

  it('le motif est renvoyé au gestionnaire et visible par le demandeur', async () => {
    const id = await request('09:00');
    const r = await call(`/api/reservations/${id}/reject`, 4, 'POST', { reason: 'Salle en travaux' });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ id, status: 'rejected', reason: 'Salle en travaux' });
    expect(await listed(id)).toMatchObject({ status: 'rejected', reason: 'Salle en travaux' });
  });
  it('sans motif : reason null', async () => {
    const id = await request('10:00');
    expect((await call(`/api/reservations/${id}/reject`, 4, 'POST', {})).status).toBe(200);
    expect((await listed(id))?.reason).toBeNull();
  });
  it('motif tronqué à 200 caractères', async () => {
    const id = await request('11:00');
    await call(`/api/reservations/${id}/reject`, 4, 'POST', { reason: 'x'.repeat(250) });
    expect((await listed(id))?.reason).toBe('x'.repeat(200));
  });
});
