import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('student','teacher','manager'))
);
CREATE TABLE IF NOT EXISTS resources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('room','equipment')),
  requires_validation INTEGER NOT NULL DEFAULT 0,
  teacher_only INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS reservations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  resource_id INTEGER NOT NULL REFERENCES resources(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL CHECK (end_ms > start_ms),
  status TEXT NOT NULL CHECK (status IN ('pending','confirmed','rejected','cancelled'))
);
CREATE INDEX IF NOT EXISTS idx_res_resource ON reservations(resource_id, start_ms);
-- Historique append-only : les triggers interdisent toute modification ou suppression.
CREATE TABLE IF NOT EXISTS history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reservation_id INTEGER NOT NULL REFERENCES reservations(id),
  at_ms INTEGER NOT NULL,
  actor_id INTEGER REFERENCES users(id),
  actor_role TEXT,
  from_status TEXT,
  to_status TEXT NOT NULL,
  note TEXT
);
CREATE TRIGGER IF NOT EXISTS history_no_update BEFORE UPDATE ON history
BEGIN SELECT RAISE(ABORT, 'history is immutable'); END;
CREATE TRIGGER IF NOT EXISTS history_no_delete BEFORE DELETE ON history
BEGIN SELECT RAISE(ABORT, 'history is immutable'); END;
`;

export function openDb(path = ':memory:'): Db {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  initSchema(db);
  return db;
}

/**
 * Crée les tables manquantes puis migre en place une base existante : les colonnes d'authentification
 * sont AJOUTÉES à la table users, sans la recréer. Ids, rôles, réservations et historique sont conservés.
 */
export function initSchema(db: Db): void {
  db.exec(SCHEMA);
  const cols = (db.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes('login')) db.exec('ALTER TABLE users ADD COLUMN login TEXT');
  if (!cols.includes('password_hash')) db.exec('ALTER TABLE users ADD COLUMN password_hash TEXT');
  // Index UNIQUE plutôt que contrainte de colonne : ALTER TABLE ne sait pas ajouter une colonne UNIQUE.
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_login ON users(login)');
}

/**
 * Comptes de DÉMONSTRATION, fictifs, documentés dans TESTS.md. Ces mots de passe ne protègent rien de réel :
 * ils ne sont posés que sur demande explicite (SEED_DEMO=1, voir index.ts) et ne doivent servir nulle part ailleurs.
 */
export const DEMO_ACCOUNTS = [
  { login: 'alice', name: 'Alice (étudiante)', role: 'student', password: 'Alice-2026!' },
  { login: 'bob', name: 'Bob (étudiant)', role: 'student', password: 'Bob-2026!' },
  { login: 'martin', name: 'Mme Martin (enseignante)', role: 'teacher', password: 'Martin-2026!' },
  { login: 'durand', name: 'M. Durand (gestionnaire)', role: 'manager', password: 'Durand-2026!' },
] as const;

/**
 * Rattache un identifiant et un mot de passe aux comptes déjà présents, sans en changer l'id ni le rôle :
 * un rôle modifié par un gestionnaire reste tel quel. Un compte qui a déjà un identifiant n'est pas touché
 * (son mot de passe n'est jamais écrasé).
 * Ne CRÉE jamais de compte : un compte renommé ou supprimé ne revient pas au redémarrage avec un mot de passe
 * public (sinon renommer « M. Durand » recréerait un gestionnaire « durand »). Les comptes viennent de seed().
 */
export function ensureDemoAccounts(db: Db, hash: (password: string) => string): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const a of DEMO_ACCOUNTS) {
      if (db.prepare('SELECT 1 FROM users WHERE login = ?').get(a.login)) continue;
      const existing = db.prepare('SELECT id FROM users WHERE name = ? AND login IS NULL ORDER BY id LIMIT 1').get(a.name) as { id: number } | undefined;
      if (existing) db.prepare('UPDATE users SET login = ?, password_hash = ? WHERE id = ?').run(a.login, hash(a.password), existing.id);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function seed(db: Db): void {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number };
  if (n > 0) return;
  const u = db.prepare('INSERT INTO users (name, role) VALUES (?, ?)');
  u.run('Alice (étudiante)', 'student');
  u.run('Bob (étudiant)', 'student');
  u.run('Mme Martin (enseignante)', 'teacher');
  u.run('M. Durand (gestionnaire)', 'manager');
  const r = db.prepare('INSERT INTO resources (name, kind, requires_validation, teacher_only) VALUES (?, ?, ?, ?)');
  r.run('Salle A101', 'room', 0, 0);
  r.run('Salle TP Réseau', 'room', 1, 1);
  r.run('Amphi 1', 'room', 1, 0);
  r.run('Vidéoprojecteur', 'equipment', 0, 0);
}
