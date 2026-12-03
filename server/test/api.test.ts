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
  it('GET /api/me et /api/resources/:id/busy', async () => {
    const me = await (await call('/api/me', 1)).json();
    expect(me).toMatchObject({ quota: 2, user: { id: 1 } });
    const ok = await call('/api/resources/1/busy?from=2026-12-10T00:00:00%2B01:00&to=2026-12-11T00:00:00%2B01:00', 2);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual([expect.objectContaining({ mine: false, status: 'confirmed' })]);
    expect((await call('/api/resources/1/busy?from=2026-12-10&to=x', 2)).status).toBe(400);
  });
});
