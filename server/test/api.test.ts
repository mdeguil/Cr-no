import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDb, seed } from '../src/db.js';
import { Service } from '../src/service.js';

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
const call = (path: string, user: number | null, method = 'GET', body?: unknown) =>
  fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(user ? { 'x-user-id': String(user) } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });

beforeAll(() => {
  const db = openDb(); seed(db);
  server = createApp(new Service(db, () => Date.parse('2026-12-01T08:00:00Z'))).listen(0);
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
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
    const bad = await fetch(base + '/api/reservations', { method: 'POST', headers: { 'content-type': 'application/json', 'x-user-id': '1' }, body: '{oops' });
    expect(bad.status).toBe(400);
  });
  it('400 sans X-User-Id, 401 utilisateur inconnu, 403 historique pour un étudiant', async () => {
    expect((await call('/api/reservations', null)).status).toBe(400);
    expect((await call('/api/reservations', 99)).status).toBe(401);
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
