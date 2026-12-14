import { DUMMY_HASH, verifyPassword } from './auth.js';
import type { Db } from './db.js';
import {
  RuleError, canCancel, canRequest, overlaps, quotaFor, validateSlot,
  type Role, type Status,
} from './domain/rules.js';

export interface User { id: number; name: string; role: Role; login: string | null }
export interface Resource { id: number; name: string; kind: string; requires_validation: number; teacher_only: number; active: number }
export interface Reservation {
  id: number; resource_id: number; user_id: number; start_ms: number; end_ms: number; status: Status;
  /** Motif donné par le gestionnaire si la demande est refusée ; null sinon, ou si aucun motif n'a été donné. */
  reason: string | null;
}
export type Clock = () => number;

const BUSY_WINDOW_MAX_MS = 8 * 24 * 60 * 60 * 1000;
const ROLES: readonly Role[] = ['student', 'teacher', 'manager'];

/** Statuts qui bloquent un créneau et comptent dans le quota. */
const ACTIVE = `('pending','confirmed')`;

/** Colonnes publiques d'un utilisateur : password_hash n'est JAMAIS lu par les requêtes qui alimentent l'API. */
const USER_COLS = 'id, name, role, login';

/** Note inscrite dans l'historique quand le gestionnaire refuse sans donner de motif. */
const DEFAULT_REJECT_NOTE = 'Refus';

/**
 * Colonnes d'une réservation, plus son motif de refus. Le motif n'est pas recopié dans reservations :
 * il est lu dans l'historique (non modifiable), qui reste la seule source. Sans motif donné : null.
 * Un refus est définitif : une réservation a au plus une ligne « rejected », et aucune si elle n'est pas refusée.
 */
const RESERVATION_COLS = `r.*, NULLIF((
  SELECT h.note FROM history h WHERE h.reservation_id = r.id AND h.to_status = 'rejected' LIMIT 1
), '${DEFAULT_REJECT_NOTE}') AS reason`;

export class Service {
  constructor(private db: Db, private now: Clock = Date.now) {}

  /** Transaction IMMEDIATE : verrou d'écriture pris avant la lecture, donc deux demandes simultanées sont sérialisées. */
  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  getUser(id: number): User {
    const u = this.db.prepare(`SELECT ${USER_COLS} FROM users WHERE id = ?`).get(id) as User | undefined;
    if (!u) throw new RuleError('unknown_user', 'Utilisateur inconnu', 401);
    return u;
  }

  private getResource(id: number): Resource {
    const r = this.db.prepare('SELECT * FROM resources WHERE id = ?').get(id) as Resource | undefined;
    if (!r) throw new RuleError('unknown_resource', 'Ressource inconnue', 404);
    return r;
  }

  private getReservation(id: number): Reservation {
    const r = this.db.prepare(`SELECT ${RESERVATION_COLS} FROM reservations r WHERE r.id = ?`).get(id) as Reservation | undefined;
    if (!r) throw new RuleError('unknown_reservation', 'Réservation inconnue', 404);
    return r;
  }

  private log(resId: number, actor: User | null, from: Status | null, to: Status, note: string | null = null): void {
    this.db
      .prepare('INSERT INTO history (reservation_id, at_ms, actor_id, actor_role, from_status, to_status, note) VALUES (?,?,?,?,?,?,?)')
      .run(resId, this.now(), actor?.id ?? null, actor?.role ?? 'system', from, to, note);
  }

  request(userId: number, resourceId: number, start: number, end: number): Reservation {
    return this.tx(() => {
      const user = this.getUser(userId);
      if (!canRequest(user.role)) throw new RuleError('forbidden', 'Un gestionnaire ne réserve pas : il valide', 403);
      const res = this.getResource(resourceId);
      if (!res.active) throw new RuleError('resource_inactive', 'Ressource indisponible');
      if (res.teacher_only && user.role !== 'teacher') {
        throw new RuleError('forbidden', 'Cette ressource est réservée aux enseignants', 403);
      }
      validateSlot(start, end, this.now());

      if (this.activeCount(userId) >= quotaFor(user.role)) {
        throw new RuleError('quota_exceeded', `Quota atteint (${quotaFor(user.role)} réservations actives)`, 409);
      }

      const clash = this.db
        .prepare(`SELECT start_ms, end_ms FROM reservations WHERE resource_id = ? AND status IN ${ACTIVE} AND start_ms < ? AND end_ms > ?`)
        .get(resourceId, end, start) as { start_ms: number; end_ms: number } | undefined;
      if (clash && overlaps({ start, end }, { start: clash.start_ms, end: clash.end_ms })) {
        throw new RuleError('overlap', 'Ce créneau chevauche une réservation existante', 409);
      }

      const status: Status = res.requires_validation ? 'pending' : 'confirmed';
      const { lastInsertRowid } = this.db
        .prepare('INSERT INTO reservations (resource_id, user_id, start_ms, end_ms, status) VALUES (?,?,?,?,?)')
        .run(resourceId, userId, start, end, status);
      const id = Number(lastInsertRowid);
      this.log(id, user, null, 'pending', 'Demande');
      if (status === 'confirmed') this.log(id, null, 'pending', 'confirmed', 'Validation automatique');
      return this.getReservation(id);
    });
  }

  private decide(managerId: number, id: number, to: 'confirmed' | 'rejected', note: string): Reservation {
    return this.tx(() => {
      const m = this.getUser(managerId);
      if (m.role !== 'manager') throw new RuleError('forbidden', 'Réservé aux gestionnaires', 403);
      const r = this.getReservation(id);
      if (r.status !== 'pending') throw new RuleError('bad_state', `Impossible : la demande est « ${r.status} »`, 409);
      // Refuser reste possible (pour solder la demande), valider un créneau déjà commencé n'a pas de sens.
      if (to === 'confirmed' && r.start_ms <= this.now()) {
        throw new RuleError('slot_started', 'Le créneau a déjà commencé : la demande ne peut plus être validée', 409);
      }
      this.db.prepare('UPDATE reservations SET status = ? WHERE id = ?').run(to, id);
      this.log(id, m, 'pending', to, note);
      return this.getReservation(id);
    });
  }

  approve(managerId: number, id: number) { return this.decide(managerId, id, 'confirmed', 'Validation'); }
  /** Motif absent, vide ou blanc : l'historique note « Refus » et le demandeur voit « aucun motif ». */
  reject(managerId: number, id: number, reason?: string) {
    return this.decide(managerId, id, 'rejected', reason?.trim() || DEFAULT_REJECT_NOTE);
  }

  cancel(userId: number, id: number): Reservation {
    return this.tx(() => {
      const u = this.getUser(userId);
      const r = this.getReservation(id);
      if (r.user_id !== u.id) throw new RuleError('forbidden', 'Vous ne pouvez annuler que vos réservations', 403);
      if (r.status !== 'pending' && r.status !== 'confirmed') {
        throw new RuleError('bad_state', `Impossible : la réservation est « ${r.status} »`, 409);
      }
      if (!canCancel(r.start_ms, this.now())) {
        throw new RuleError('too_late', "Annulation impossible moins de 24 h avant le début", 409);
      }
      this.db.prepare("UPDATE reservations SET status = 'cancelled' WHERE id = ?").run(id);
      this.log(id, u, r.status, 'cancelled', 'Annulation');
      return this.getReservation(id);
    });
  }

  /** Liste des comptes : réservée au gestionnaire (elle sert à gérer les rôles). */
  listUsers(requesterId: number): User[] {
    if (this.getUser(requesterId).role !== 'manager') throw new RuleError('forbidden', 'Réservé aux gestionnaires', 403);
    return this.db.prepare(`SELECT ${USER_COLS} FROM users ORDER BY id`).all() as unknown as User[];
  }

  /**
   * Vérifie un identifiant et un mot de passe. Renvoie null sans dire lequel des deux est faux.
   * Identifiant inconnu : on vérifie quand même un hash factice, pour que le temps de réponse soit le même.
   */
  authenticate(login: string, password: string): User | null {
    const row = this.db.prepare('SELECT id, password_hash FROM users WHERE login = ?')
      .get(login.trim().toLowerCase()) as { id: number; password_hash: string | null } | undefined;
    if (!row?.password_hash) {
      verifyPassword(password, DUMMY_HASH);
      return null;
    }
    return verifyPassword(password, row.password_hash) ? this.getUser(row.id) : null;
  }

  /** Réservations qui comptent dans le quota : en attente ou confirmées, et pas encore terminées. */
  private activeCount(userId: number): number {
    const { n } = this.db
      .prepare(`SELECT COUNT(*) AS n FROM reservations WHERE user_id = ? AND status IN ${ACTIVE} AND end_ms > ?`)
      .get(userId, this.now()) as { n: number };
    return n;
  }

  /** Profil courant, pour que l'interface affiche le quota réel au lieu de le recoder. */
  me(userId: number): { user: User; quota: number; active: number } {
    const user = this.getUser(userId);
    return { user, quota: quotaFor(user.role), active: this.activeCount(userId) };
  }

  /**
   * Créneaux occupés d'une ressource sur une fenêtre, pour les montrer avant la demande.
   * Ne renvoie ni l'identité ni l'id des autres demandeurs : seulement les horaires, le statut et « mine ».
   */
  busySlots(userId: number, resourceId: number, from: number, to: number): { start_ms: number; end_ms: number; status: Status; mine: boolean }[] {
    this.getUser(userId);
    this.getResource(resourceId);
    if (to <= from) throw new RuleError('invalid_slot', 'La fin de la période doit être après son début', 400);
    if (to - from > BUSY_WINDOW_MAX_MS) throw new RuleError('window_too_long', 'Période limitée à 8 jours', 400);
    const rows = this.db
      .prepare(`SELECT start_ms, end_ms, status, user_id FROM reservations WHERE resource_id = ? AND status IN ${ACTIVE} AND start_ms < ? AND end_ms > ? ORDER BY start_ms`)
      .all(resourceId, to, from) as unknown as (Reservation & { user_id: number })[];
    return rows.map((r) => ({ start_ms: r.start_ms, end_ms: r.end_ms, status: r.status, mine: r.user_id === userId }));
  }

  listResources(): Resource[] {
    return this.db.prepare('SELECT * FROM resources ORDER BY name').all() as unknown as Resource[];
  }

  /** Étudiant/enseignant : ses réservations. Gestionnaire : toutes. */
  listReservations(userId: number): Reservation[] {
    const u = this.getUser(userId);
    const sql = u.role === 'manager'
      ? `SELECT ${RESERVATION_COLS} FROM reservations r ORDER BY r.start_ms`
      : `SELECT ${RESERVATION_COLS} FROM reservations r WHERE r.user_id = ? ORDER BY r.start_ms`;
    const st = this.db.prepare(sql);
    return (u.role === 'manager' ? st.all() : st.all(userId)) as unknown as Reservation[];
  }

  history(userId: number): unknown[] {
    const u = this.getUser(userId);
    if (u.role !== 'manager') throw new RuleError('forbidden', "L'historique complet est réservé aux gestionnaires", 403);
    return this.db.prepare('SELECT * FROM history ORDER BY id').all();
  }

  createResource(userId: number, r: { name: string; kind: 'room' | 'equipment'; requires_validation: boolean; teacher_only: boolean }): Resource {
    const u = this.getUser(userId);
    if (u.role !== 'manager') throw new RuleError('forbidden', 'Réservé aux gestionnaires', 403);
    if (!r.name?.trim() || !['room', 'equipment'].includes(r.kind)) throw new RuleError('invalid_resource', 'Nom ou type invalide', 400);
    try {
      const { lastInsertRowid } = this.db
        .prepare('INSERT INTO resources (name, kind, requires_validation, teacher_only) VALUES (?,?,?,?)')
        .run(r.name.trim(), r.kind, r.requires_validation ? 1 : 0, r.teacher_only ? 1 : 0);
      return this.getResource(Number(lastInsertRowid));
    } catch (e) {
      // Seule la violation de la contrainte UNIQUE sur le nom est une erreur métier ; le reste remonte (500).
      if (e instanceof Error && e.message.includes('UNIQUE constraint failed')) {
        throw new RuleError('duplicate_resource', 'Une ressource porte déjà ce nom', 409);
      }
      throw e;
    }
  }

  /**
   * Interdire de changer son propre rôle garantit qu'il reste toujours au moins un gestionnaire :
   * seul un gestionnaire peut en rétrograder un autre, et il reste lui-même gestionnaire.
   */
  setUserRole(managerId: number, userId: number, role: Role): User {
    return this.tx(() => {
      const m = this.getUser(managerId);
      if (m.role !== 'manager') throw new RuleError('forbidden', 'Réservé aux gestionnaires', 403);
      if (!ROLES.includes(role)) throw new RuleError('invalid_role', 'Rôle inconnu', 400);
      if (managerId === userId) throw new RuleError('own_role', 'Vous ne pouvez pas modifier votre propre rôle', 409);
      this.getUser(userId);
      this.db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, userId);
      return this.getUser(userId);
    });
  }

  exportCsv(userId: number): string {
    const rows = this.listReservations(userId);
    const resName = new Map(this.listResources().map((r) => [r.id, r.name]));
    const esc = (v: string | number) => {
      let s = String(v);
      if (/^[=+\-@]/.test(s)) s = `'${s}`; // neutralise l'injection de formules Excel
      return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = ['id,ressource,utilisateur,debut_utc,fin_utc,statut'];
    for (const r of rows) {
      lines.push([r.id, resName.get(r.resource_id) ?? r.resource_id, this.getUser(r.user_id).name,
        new Date(r.start_ms).toISOString(), new Date(r.end_ms).toISOString(), r.status].map(esc).join(','));
    }
    return lines.join('\n') + '\n';
  }
}
