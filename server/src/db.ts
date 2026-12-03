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
  db.exec(SCHEMA);
  return db;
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
