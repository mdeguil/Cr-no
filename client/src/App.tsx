import { useCallback, useEffect, useState } from 'react';
import {
  api, downloadCsv, fmt, localToIso, ROLE_LABEL, STATUS_LABEL,
  type HistoryEntry, type Reservation, type Resource, type Status, type User,
} from './api';

const STATUS_STYLE: Record<Status, string> = {
  pending: 'bg-amber-100 text-amber-800',
  confirmed: 'bg-emerald-100 text-emerald-800',
  rejected: 'bg-rose-100 text-rose-800',
  cancelled: 'bg-slate-200 text-slate-600',
};

const btn = 'rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50';

export default function App() {
  const [users, setUsers] = useState<User[]>([]);
  const [userId, setUserId] = useState<number | null>(null);
  const [resources, setResources] = useState<Resource[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const user = users.find((u) => u.id === userId) ?? null;

  const refresh = useCallback(async () => {
    const [us, rs] = await Promise.all([api<User[]>(null, '/users'), api<Resource[]>(null, '/resources')]);
    setUsers(us);
    setResources(rs);
    if (userId) {
      setReservations(await api<Reservation[]>(userId, '/reservations'));
      const me = us.find((u) => u.id === userId);
      setHistory(me?.role === 'manager' ? await api<HistoryEntry[]>(userId, '/history') : []);
    }
  }, [userId]);

  useEffect(() => { refresh().catch((e) => setFlash({ ok: false, text: e.message })); }, [refresh]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      setFlash({ ok: true, text: ok });
      await refresh();
    } catch (e) {
      setFlash({ ok: false, text: (e as Error).message });
    }
  };

  return (
    <div className="mx-auto max-w-5xl p-6 space-y-6 text-slate-800">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Réservation de salles et de matériel</h1>
        <label className="flex items-center gap-2 text-sm">
          Connecté en tant que
          <select className="rounded-md border border-slate-300 bg-white px-2 py-1"
            value={userId ?? ''} onChange={(e) => { setFlash(null); setUserId(e.target.value ? Number(e.target.value) : null); }}>
            <option value="">— choisir —</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name} · {ROLE_LABEL[u.role]}</option>)}
          </select>
        </label>
      </header>

      {flash && (
        <div role="status" className={`rounded-md px-4 py-2 text-sm ${flash.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
          {flash.text}
        </div>
      )}

      {!user ? (
        <p className="text-slate-500">Choisissez un utilisateur pour commencer.</p>
      ) : (
        <>
          {user.role !== 'manager' && (
            <RequestForm user={user} resources={resources}
              onSubmit={(b) => run(() => api(user.id, '/reservations', 'POST', b), 'Demande enregistrée')} />
          )}
          <ReservationList user={user} users={users} resources={resources} reservations={reservations}
            onCancel={(id) => run(() => api(user.id, `/reservations/${id}/cancel`, 'POST'), 'Réservation annulée')}
            onApprove={(id) => run(() => api(user.id, `/reservations/${id}/approve`, 'POST'), 'Demande validée')}
            onReject={(id, reason) => run(() => api(user.id, `/reservations/${id}/reject`, 'POST', { reason }), 'Demande refusée')}
            onExport={() => run(() => downloadCsv(user.id), 'Export CSV téléchargé')} />
          {user.role === 'manager' && (
            <>
              <ResourceAdmin resources={resources}
                onCreate={(b) => run(() => api(user.id, '/resources', 'POST', b), 'Ressource créée')} />
              <UserAdmin users={users} me={user}
                onRole={(id, role) => run(() => api(user.id, `/users/${id}/role`, 'PUT', { role }), 'Rôle modifié')} />
              <HistoryTable history={history} users={users} />
            </>
          )}
        </>
      )}
    </div>
  );
}

function Card({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function RequestForm({ user, resources, onSubmit }: {
  user: User; resources: Resource[];
  onSubmit: (b: { resourceId: number; start: string; end: string }) => Promise<void>;
}) {
  const allowed = resources.filter((r) => r.active && (!r.teacher_only || user.role === 'teacher'));
  const [resourceId, setResourceId] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [busy, setBusy] = useState(false);
  const selected = allowed.find((r) => r.id === Number(resourceId));

  return (
    <Card title="Nouvelle demande">
      <form className="grid gap-3 sm:grid-cols-4 sm:items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          await onSubmit({ resourceId: Number(resourceId), start: localToIso(start), end: localToIso(end) });
          setBusy(false);
        }}>
        <label className="text-sm">Ressource
          <select required className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5" value={resourceId} onChange={(e) => setResourceId(e.target.value)}>
            <option value="">— choisir —</option>
            {allowed.map((r) => <option key={r.id} value={r.id}>{r.name}{r.requires_validation ? ' (validation)' : ''}</option>)}
          </select>
        </label>
        <label className="text-sm">Début
          <input required type="datetime-local" step={900} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="text-sm">Fin
          <input required type="datetime-local" step={900} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
        <button disabled={busy} className={`${btn} bg-indigo-600 text-white hover:bg-indigo-700`}>Demander</button>
      </form>
      <p className="mt-2 text-xs text-slate-500">
        {selected ? (selected.requires_validation ? 'Cette ressource nécessite la validation d’un gestionnaire.' : 'Cette ressource est confirmée automatiquement.') : ''}
        {' '}Quota : {user.role === 'teacher' ? 5 : 2} réservations actives. Annulation jusqu’à 24 h avant le début.
      </p>
    </Card>
  );
}

function ReservationList({ user, users, resources, reservations, onCancel, onApprove, onReject, onExport }: {
  user: User; users: User[]; resources: Resource[]; reservations: Reservation[];
  onCancel: (id: number) => void; onApprove: (id: number) => void; onReject: (id: number, reason: string) => void; onExport: () => void;
}) {
  const manager = user.role === 'manager';
  const name = (id: number) => resources.find((r) => r.id === id)?.name ?? `#${id}`;
  const who = (id: number) => users.find((u) => u.id === id)?.name ?? `#${id}`;
  const sorted = manager ? [...reservations].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending')) : reservations;

  return (
    <Card title={manager ? 'Toutes les réservations' : 'Mes réservations'}
      action={<button onClick={onExport} className={`${btn} border border-slate-300 hover:bg-slate-50`}>Exporter CSV</button>}>
      {sorted.length === 0 ? <p className="text-sm text-slate-500">Aucune réservation.</p> : (
        <table className="w-full text-sm">
          <thead className="text-left text-slate-500">
            <tr><th className="py-1">Ressource</th>{manager && <th>Demandeur</th>}<th>Début</th><th>Fin</th><th>Statut</th><th /></tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.id} className="border-t border-slate-100">
                <td className="py-2">{name(r.resource_id)}</td>
                {manager && <td>{who(r.user_id)}</td>}
                <td>{fmt(r.start_ms)}</td>
                <td>{fmt(r.end_ms)}</td>
                <td><span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLE[r.status]}`}>{STATUS_LABEL[r.status]}</span></td>
                <td className="space-x-2 text-right">
                  {manager && r.status === 'pending' && (
                    <>
                      <button onClick={() => onApprove(r.id)} className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}>Valider</button>
                      <button onClick={() => { const reason = prompt('Motif du refus ?'); if (reason !== null) onReject(r.id, reason || 'Refus'); }}
                        className={`${btn} bg-rose-600 text-white hover:bg-rose-700`}>Refuser</button>
                    </>
                  )}
                  {!manager && (r.status === 'pending' || r.status === 'confirmed') && (
                    <button onClick={() => confirm('Annuler cette réservation ?') && onCancel(r.id)} className={`${btn} border border-slate-300 hover:bg-slate-50`}>Annuler</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function ResourceAdmin({ resources, onCreate }: {
  resources: Resource[];
  onCreate: (b: { name: string; kind: 'room' | 'equipment'; requires_validation: boolean; teacher_only: boolean }) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'room' | 'equipment'>('room');
  const [validation, setValidation] = useState(false);
  const [teacherOnly, setTeacherOnly] = useState(false);
  return (
    <Card title="Ressources">
      <ul className="mb-4 grid gap-1 text-sm sm:grid-cols-2">
        {resources.map((r) => (
          <li key={r.id}>
            <span className="font-medium">{r.name}</span>
            <span className="text-slate-500"> · {r.kind === 'room' ? 'salle' : 'matériel'}{r.requires_validation ? ' · validation' : ' · auto'}{r.teacher_only ? ' · enseignants' : ''}</span>
          </li>
        ))}
      </ul>
      <form className="flex flex-wrap items-end gap-3 text-sm"
        onSubmit={async (e) => { e.preventDefault(); await onCreate({ name, kind, requires_validation: validation, teacher_only: teacherOnly }); setName(''); }}>
        <label>Nom<input required value={name} onChange={(e) => setName(e.target.value)} className="ml-2 rounded-md border border-slate-300 px-2 py-1" /></label>
        <select value={kind} onChange={(e) => setKind(e.target.value as 'room' | 'equipment')} className="rounded-md border border-slate-300 px-2 py-1">
          <option value="room">Salle</option><option value="equipment">Matériel</option>
        </select>
        <label className="flex items-center gap-1"><input type="checkbox" checked={validation} onChange={(e) => setValidation(e.target.checked)} />Validation requise</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={teacherOnly} onChange={(e) => setTeacherOnly(e.target.checked)} />Enseignants seulement</label>
        <button className={`${btn} bg-indigo-600 text-white hover:bg-indigo-700`}>Ajouter</button>
      </form>
    </Card>
  );
}

function UserAdmin({ users, me, onRole }: { users: User[]; me: User; onRole: (id: number, role: User['role']) => void }) {
  return (
    <Card title="Rôles des utilisateurs">
      <ul className="space-y-1 text-sm">
        {users.filter((u) => u.id !== me.id).map((u) => (
          <li key={u.id} className="flex items-center justify-between">
            <span>{u.name}</span>
            <select value={u.role} onChange={(e) => onRole(u.id, e.target.value as User['role'])} className="rounded-md border border-slate-300 px-2 py-1">
              {(['student', 'teacher', 'manager'] as const).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function HistoryTable({ history, users }: { history: HistoryEntry[]; users: User[] }) {
  const who = (id: number | null) => (id === null ? 'Système' : users.find((u) => u.id === id)?.name ?? `#${id}`);
  return (
    <Card title="Historique (non modifiable)">
      <div className="max-h-80 overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-white text-left text-slate-500">
            <tr><th className="py-1">Date</th><th>Résa</th><th>Acteur</th><th>Transition</th><th>Note</th></tr>
          </thead>
          <tbody>
            {[...history].reverse().map((h) => (
              <tr key={h.id} className="border-t border-slate-100">
                <td className="py-1">{fmt(h.at_ms)}</td>
                <td>#{h.reservation_id}</td>
                <td>{who(h.actor_id)}</td>
                <td>{h.from_status ? STATUS_LABEL[h.from_status] : '—'} → {STATUS_LABEL[h.to_status]}</td>
                <td className="text-slate-500">{h.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
