import { useState } from 'react';
import {
  api, downloadCsv, ROLE_LABEL, STATUS_LABEL,
  type HistoryEntry, type Reservation, type Resource, type Role, type Status, type User,
} from '../api';
import { fmtDateTime, fmtHours, fmtDay, fmtDayCap } from '../time';
import { Button, Empty, Initials, PageTitle, Panel, RoleTag, StatusBadge, useToast } from '../ui';

const FILTERS: (Status | 'all')[] = ['all', 'pending', 'confirmed', 'rejected', 'cancelled'];

export function AllReservations({ me, users, resources, reservations }: {
  me: User; users: User[]; resources: Resource[]; reservations: Reservation[];
}) {
  const toast = useToast();
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const shown = reservations.filter((r) => filter === 'all' || r.status === filter).sort((a, b) => b.start_ms - a.start_ms);
  const count = (f: Status | 'all') => reservations.filter((r) => f === 'all' || r.status === f).length;

  return (
    <>
      <PageTitle title="Toutes les réservations"
        action={<Button variant="secondary" onClick={() => downloadCsv(me.id).catch((e) => toast(false, e.message))}>Exporter en CSV</Button>} />
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filtrer par statut">
        {FILTERS.map((f) => (
          <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}
            className={`rounded-full border px-3 py-1.5 text-[14px] font-semibold ${filter === f ? 'border-ink bg-ink text-white' : 'border-line bg-white hover:border-ink-2'}`}>
            {f === 'all' ? 'Toutes' : STATUS_LABEL[f]} <span className="font-mono opacity-70">{count(f)}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? <Empty title="Aucune réservation avec ce statut." /> : (
        <Panel className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[15px]">
            <thead className="border-b border-line text-[13px] uppercase tracking-wide text-ink-2">
              <tr><th className="px-4 py-2.5 font-semibold">Créneau</th><th className="font-semibold">Ressource</th><th className="font-semibold">Demandeur</th><th className="pr-4 font-semibold">Statut</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3"><span>{fmtDayCap(r.start_ms)}</span> <span className="font-mono">{fmtHours(r.start_ms, r.end_ms)}</span></td>
                  <td className="font-semibold">{resources.find((x) => x.id === r.resource_id)?.name}</td>
                  <td>{users.find((u) => u.id === r.user_id)?.name}</td>
                  <td className="pr-4"><StatusBadge status={r.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}

export function Resources({ me, resources, onChange }: { me: User; resources: Resource[]; onChange: () => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'room' | 'equipment'>('room');
  const [validation, setValidation] = useState(false);
  const [teacherOnly, setTeacherOnly] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api(me.id, '/resources', 'POST', { name, kind, requires_validation: validation, teacher_only: teacherOnly });
      toast(true, `Ressource ajoutée : ${name.trim()}.`);
      setName('');
      onChange();
    } catch (err) {
      toast(false, (err as Error).message);
    }
  }

  return (
    <>
      <PageTitle title="Ressources" hint="Ce qui peut être réservé, et à quelles conditions." />
      <Panel className="mb-6 divide-y divide-line">
        {resources.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <span className="text-[16px] font-semibold">{r.name} <span className="font-normal text-ink-2">· {r.kind === 'room' ? 'salle' : 'matériel'}</span></span>
            <span className="flex flex-wrap gap-1.5 text-[13px]">
              <Tag>{r.requires_validation ? 'Sur validation' : 'Confirmée immédiatement'}</Tag>
              {r.teacher_only ? <Tag>Enseignants seulement</Tag> : null}
            </span>
          </div>
        ))}
      </Panel>

      <Panel className="p-5">
        <h2 className="mb-4 text-[19px] font-bold">Ajouter une ressource</h2>
        <form onSubmit={create} className="grid gap-4 sm:grid-cols-2">
          <label className="text-[14px] font-semibold text-ink-2">Nom
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex. : Salle B204"
              className="mt-1 block min-h-11 w-full rounded-lg border border-line px-3 text-[16px] text-ink focus:border-ink" />
          </label>
          <fieldset className="text-[14px] font-semibold text-ink-2">
            <legend>Type</legend>
            <div className="mt-1 flex gap-2">
              {(['room', 'equipment'] as const).map((k) => (
                <label key={k} className={`flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-lg border-2 text-[15px] text-ink
                  has-[:focus-visible]:outline has-[:focus-visible]:outline-3 ${kind === k ? 'border-ink' : 'border-line'}`}>
                  <input type="radio" name="kind" className="sr-only" checked={kind === k} onChange={() => setKind(k)} />
                  {k === 'room' ? 'Salle' : 'Matériel'}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex items-start gap-3 text-[15px]">
            <input type="checkbox" checked={validation} onChange={(e) => setValidation(e.target.checked)} className="mt-1 size-4 accent-ink" />
            <span><strong>Validation requise</strong><br /><span className="text-ink-2">Chaque demande devra être validée par un gestionnaire.</span></span>
          </label>
          <label className="flex items-start gap-3 text-[15px]">
            <input type="checkbox" checked={teacherOnly} onChange={(e) => setTeacherOnly(e.target.checked)} className="mt-1 size-4 accent-ink" />
            <span><strong>Enseignants seulement</strong><br /><span className="text-ink-2">Par exemple une salle de TP.</span></span>
          </label>
          <div className="sm:col-span-2"><Button type="submit">Ajouter la ressource</Button></div>
        </form>
      </Panel>
    </>
  );
}

export function Users({ me, users, onChange }: { me: User; users: User[]; onChange: () => void }) {
  const toast = useToast();
  async function setRole(u: User, role: Role) {
    try {
      await api(me.id, `/users/${u.id}/role`, 'PUT', { role });
      toast(true, `${u.name} est maintenant ${ROLE_LABEL[role].toLowerCase()}.`);
      onChange();
    } catch (e) {
      toast(false, (e as Error).message);
    }
  }
  return (
    <>
      <PageTitle title="Utilisateurs"
        hint="Le rôle fixe le quota (2 pour un étudiant, 5 pour un enseignant) et l’accès aux salles de TP. Les réservations existantes sont conservées." />
      <Panel className="divide-y divide-line">
        {users.map((u) => (
          <div key={u.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <Initials name={u.name} />
            <span className="flex-1 text-[16px] font-semibold">{u.name}</span>
            {u.id === me.id ? (
              <span className="text-[14px] text-ink-2">Vous · <RoleTag role={u.role} /></span>
            ) : (
              <label className="text-[14px] text-ink-2">
                <span className="sr-only">Rôle de {u.name}</span>
                <select value={u.role} onChange={(e) => setRole(u, e.target.value as Role)}
                  className="min-h-10 rounded-lg border border-line bg-white px-2 text-[15px] text-ink">
                  {(['student', 'teacher', 'manager'] as const).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                </select>
              </label>
            )}
          </div>
        ))}
      </Panel>
      <p className="mt-3 text-[14px] text-ink-2">Vous ne pouvez pas modifier votre propre rôle : il reste ainsi toujours au moins un gestionnaire.</p>
    </>
  );
}

export function History({ history, users, resources, reservations }: {
  history: HistoryEntry[]; users: User[]; resources: Resource[]; reservations: Reservation[];
}) {
  const who = (id: number | null) => (id === null ? 'Le système' : users.find((u) => u.id === id)?.name ?? 'Utilisateur inconnu');
  const describe = (resId: number) => {
    const r = reservations.find((x) => x.id === resId);
    if (!r) return `Réservation n° ${resId}`;
    return `${resources.find((x) => x.id === r.resource_id)?.name ?? 'Ressource'} · ${fmtDay(r.start_ms)} ${fmtHours(r.start_ms, r.end_ms)}`;
  };
  return (
    <>
      <PageTitle title="Historique" hint="Chaque demande, validation, refus et annulation, du plus récent au plus ancien. Cet historique ne peut être ni modifié ni effacé." />
      {history.length === 0 ? <Empty title="Aucun événement pour l’instant." /> : (
        <ol className="relative space-y-0 border-l-2 border-line pl-6">
          {[...history].reverse().map((h) => (
            <li key={h.id} className="relative pb-5">
              <span aria-hidden className="absolute -left-[31px] top-1.5 size-3 rounded-full border-2 border-white bg-ink" />
              <p className="font-mono text-[13px] text-ink-2">{fmtDateTime(h.at_ms)}</p>
              <p className="mt-0.5 text-[15px]">
                <strong>{who(h.actor_id)}</strong>{' '}
                {h.from_status ? <>passe la demande de <StatusBadge status={h.from_status} /> à</> : 'crée une demande'}{' '}
                <StatusBadge status={h.to_status} />
              </p>
              <p className="text-[14px] text-ink-2">{describe(h.reservation_id)}{h.note && h.note !== 'Demande' ? ` — « ${h.note} »` : ''}</p>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

function Tag({ children }: { children: React.ReactNode }) {
  return <span className="rounded border border-line px-2 py-0.5 font-semibold text-ink-2">{children}</span>;
}
