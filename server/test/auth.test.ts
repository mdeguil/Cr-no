import { DatabaseSync } from 'node:sqlite';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { type AuthConfig, hashPassword, loadSecret, signToken, verifyPassword, verifyToken } from '../src/auth.js';
import { DEMO_ACCOUNTS, ensureDemoAccounts, initSchema, openDb, seed } from '../src/db.js';
import { Service } from '../src/service.js';

// Horloge figée, partagée par le Service et les jetons : aucun test ne dépend de Date.now().
const NOW = Date.parse('2026-12-01T08:00:00Z');
const NOW_S = NOW / 1000;
const cfg: AuthConfig = { secret: new TextEncoder().encode('cle-de-test-uniquement-pour-vitest-0123456789'), now: () => NOW };
const at = (ms: number): AuthConfig => ({ ...cfg, now: () => ms });
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');

describe('mots de passe (scrypt)', () => {
  it('vérifie le bon mot de passe, refuse les autres', () => {
    const h = hashPassword('Secret-1');
    expect(h).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(verifyPassword('Secret-1', h)).toBe(true);
    expect(verifyPassword('secret-1', h)).toBe(false);
    expect(verifyPassword('', h)).toBe(false);
  });
  it('sel aléatoire : deux hash du même mot de passe diffèrent', () => {
    expect(hashPassword('x')).not.toBe(hashPassword('x'));
  });
  it('hash mal formé : refusé sans planter', () => {
    expect(verifyPassword('x', 'md5$abc')).toBe(false);
    expect(verifyPassword('x', '')).toBe(false);
    // Relecture T-14 : hash non hexadécimal → tampon vide ; sans contrôle de longueur on comparerait deux tampons vides.
    expect(verifyPassword('x', 'scrypt$aa$zz')).toBe(false);
    expect(verifyPassword('x', 'scrypt$aa$abcd')).toBe(false);
  });
});

describe('jetons JWT', () => {
  it('aller-retour : le jeton porte l’id, et rien d’autre que les champs standard', async () => {
    const t = await signToken(7, cfg);
    expect(await verifyToken(t, cfg)).toBe(7);
    const payload = JSON.parse(Buffer.from(t.split('.')[1]!, 'base64url').toString());
    expect(Object.keys(payload).sort()).toEqual(['exp', 'iat', 'iss', 'sub']);
  });
  it('expiration à 2 h pile : valable à 1 h 59 min 59 s, refusé à 2 h', async () => {
    const t = await signToken(7, cfg);
    expect(await verifyToken(t, at(NOW + 7199_000))).toBe(7);
    expect(await verifyToken(t, at(NOW + 7200_000))).toBeNull();
  });
  it('refuse un jeton signé avec une autre clé', async () => {
    const other = { secret: new TextEncoder().encode('une-autre-cle-de-test-tout-aussi-longue-0000') };
    expect(await verifyToken(await signToken(7, other), cfg)).toBeNull();
  });
  it('refuse un jeton dont le contenu a été modifié (sub 7 → 4, signature d’origine)', async () => {
    const [h, , s] = (await signToken(7, cfg)).split('.');
    const forged = `${h}.${b64({ sub: '4', iss: 'reservations', iat: NOW_S, exp: NOW_S + 3600 })}.${s}`;
    expect(await verifyToken(forged, cfg)).toBeNull();
  });
  it('refuse « alg: none » (jeton non signé)', async () => {
    const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: '4', iss: 'reservations', exp: NOW_S + 3600 })}.`;
    expect(await verifyToken(none, cfg)).toBeNull();
  });
  it('refuse les déchets', async () => {
    expect(await verifyToken('abc', cfg)).toBeNull();
    expect(await verifyToken('', cfg)).toBeNull();
  });
  it('JWT_SECRET : trop court → erreur au démarrage ; absent → clé aléatoire et avertissement', () => {
    expect(() => loadSecret('a-remplacer')).toThrow(/32 caractères/);
    const warnings: string[] = [];
    expect(loadSecret(undefined, (m) => warnings.push(m))).toHaveLength(32);
    expect(warnings).toHaveLength(1);
  });
});

describe('migration : les comptes et rôles déjà présents sont conservés', () => {
  it('une base créée avant l’authentification garde ses ids, ses rôles et ses réservations', () => {
    const db = new DatabaseSync(':memory:');
    // Schéma de la table users AVANT T-14 (sans login ni mot de passe).
    db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('student','teacher','manager')))`);
    const u = db.prepare('INSERT INTO users (name, role) VALUES (?, ?)');
    u.run('Alice (étudiante)', 'student');
    u.run('Bob (étudiant)', 'teacher'); // rôle modifié par un gestionnaire avant la migration
    u.run('Mme Martin (enseignante)', 'teacher');
    u.run('M. Durand (gestionnaire)', 'manager');
    initSchema(db);
    db.exec("INSERT INTO resources (name, kind) VALUES ('Salle', 'room')");
    db.exec("INSERT INTO reservations (resource_id, user_id, start_ms, end_ms, status) VALUES (1, 2, 1, 2, 'confirmed')");

    ensureDemoAccounts(db, hashPassword);
    const svc = new Service(db);
    const bob = svc.authenticate('bob', 'Bob-2026!');
    expect(bob).toMatchObject({ id: 2, role: 'teacher', login: 'bob' }); // id ET rôle modifié conservés
    expect(svc.listReservations(2)).toHaveLength(1);
    expect((db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n).toBe(4); // aucun doublon
  });
  it('relancée, elle n’écrase pas un mot de passe existant', () => {
    const db = openDb(); seed(db);
    ensureDemoAccounts(db, hashPassword);
    const before = db.prepare("SELECT password_hash FROM users WHERE login = 'alice'").get();
    ensureDemoAccounts(db, hashPassword);
    expect(db.prepare("SELECT password_hash FROM users WHERE login = 'alice'").get()).toEqual(before);
  });
  it('ne crée jamais de compte : un gestionnaire renommé ne revient pas avec le mot de passe public', () => {
    const db = openDb(); seed(db);
    db.exec("UPDATE users SET name = 'M. Durand' WHERE id = 4");
    ensureDemoAccounts(db, hashPassword);
    expect(db.prepare("SELECT id FROM users WHERE login = 'durand'").get()).toBeUndefined();
    expect((db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n).toBe(4);
    expect((db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'manager'").get() as { n: number }).n).toBe(1);
  });
  it('base sans comptes : aucun compte créé', () => {
    const db = openDb();
    ensureDemoAccounts(db, hashPassword);
    expect((db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n).toBe(0);
  });
  it('identifiant unique en base', () => {
    const db = openDb(); seed(db); ensureDemoAccounts(db, hashPassword);
    expect(() => db.exec("UPDATE users SET login = 'alice' WHERE login = 'bob'")).toThrow(/UNIQUE/);
  });
});

describe('API : connexion et protection des routes', () => {
  let base = '';
  let server: ReturnType<ReturnType<typeof createApp>['listen']>;
  const login = (body: unknown) =>
    fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const get = (path: string, token?: string, init: RequestInit = {}) =>
    fetch(base + path, { ...init, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  const tokenOf = async (l: string, p: string) => (await (await login({ login: l, password: p })).json()).token as string;

  beforeAll(() => {
    const db = openDb(); seed(db); ensureDemoAccounts(db, hashPassword);
    server = createApp(new Service(db, () => NOW), cfg).listen(0);
    base = `http://localhost:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { server.close(); });

  it('connexion réussie : jeton + profil, sans le hash du mot de passe', async () => {
    const r = await login({ login: 'durand', password: 'Durand-2026!' });
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.user).toEqual({ id: 4, name: 'M. Durand (gestionnaire)', role: 'manager', login: 'durand' });
    expect(body.expiresIn).toBe(7200);
    expect(JSON.stringify(body)).not.toMatch(/password|scrypt/);
  });
  it('identifiant insensible à la casse et aux espaces', async () => {
    expect((await login({ login: '  Alice ', password: 'Alice-2026!' })).status).toBe(200);
  });
  // Limite assumée : ce test compare les réponses, pas leur durée. Que la vérification factice (DUMMY_HASH)
  // égalise le temps de réponse n'est pas testé automatiquement (une mesure de temps serait instable en CI).
  it('mauvais mot de passe et identifiant inconnu : même réponse 401', async () => {
    const wrong = await login({ login: 'alice', password: 'Bob-2026!' });
    const unknown = await login({ login: 'personne', password: 'Alice-2026!' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
  });
  it('corps de plus de 10 ko : 413, pas 500', async () => {
    const r = await login({ login: 'alice', password: 'x'.repeat(11_000) });
    expect(r.status).toBe(413);
    expect((await r.json()).error).toBe('too_large');
  });
  it('champs manquants ou non textuels : 400', async () => {
    expect((await login({ login: 'alice' })).status).toBe(400);
    expect((await login({ login: 'alice', password: 123 })).status).toBe(400);
    expect((await login({ login: 'alice', password: 'x'.repeat(201) })).status).toBe(400);
  });
  it('toutes les routes hors connexion exigent un jeton valide', async () => {
    for (const p of ['/api/me', '/api/resources', '/api/reservations', '/api/history', '/api/users', '/api/reservations/export.csv']) {
      expect((await get(p)).status, p).toBe(401);
      expect((await get(p, 'pas-un-jeton')).status, p).toBe(401);
    }
    const r = await get('/api/me', undefined, { headers: { 'x-user-id': '4' } }); // l'ancien en-tête ne donne plus accès
    expect(r.status).toBe(401);
  });
  it('jeton valide d’un compte qui n’existe pas (ou plus) : 401', async () => {
    expect((await get('/api/me', await signToken(99, cfg))).status).toBe(401);
  });
  it('jeton expiré : 401 avec le code « unauthenticated »', async () => {
    const r = await get('/api/me', await signToken(1, at(NOW - 3 * 3600_000)));
    expect(r.status).toBe(401);
    expect((await r.json()).error).toBe('unauthenticated');
  });
  it('le rôle est relu en base : un changement s’applique sans se reconnecter', async () => {
    const bob = await tokenOf('bob', 'Bob-2026!');
    const durand = await tokenOf('durand', 'Durand-2026!');
    expect((await (await get('/api/me', bob)).json()).user.role).toBe('student');
    await get('/api/users/2/role', durand, { method: 'PUT', body: JSON.stringify({ role: 'teacher' }) });
    expect((await (await get('/api/me', bob)).json()).user.role).toBe('teacher'); // même jeton
  });
  it('liste des comptes : gestionnaire seulement, jamais de hash', async () => {
    expect((await get('/api/users', await tokenOf('alice', 'Alice-2026!'))).status).toBe(403);
    const r = await get('/api/users', await tokenOf('durand', 'Durand-2026!'));
    expect(r.status).toBe(200);
    const users = await r.json();
    expect(users.map((u: { login: string }) => u.login)).toEqual(DEMO_ACCOUNTS.map((a) => a.login));
    expect(JSON.stringify(users)).not.toMatch(/password|scrypt/);
  });
});
