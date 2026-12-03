import { useCallback, useEffect, useState } from 'react';
import { api, ROLE_LABEL, type HistoryEntry, type Me, type Reservation, type Resource, type User } from './api';
import { AllReservations, History, Resources, Users } from './pages/Admin';
import { Book } from './pages/Book';
import { MyReservations } from './pages/MyReservations';
import { Queue } from './pages/Queue';
import { Initials, RoleTag, ToastProvider, useToast } from './ui';

type Page = 'book' | 'mine' | 'queue' | 'all' | 'resources' | 'users' | 'history';
const STORAGE_KEY = 'reservations.userId';

export default function App() {
  return <ToastProvider><Shell /></ToastProvider>;
}

function Shell() {
  const toast = useToast();
  const [users, setUsers] = useState<User[]>([]);
  const [resources, setResources] = useState<Resource[]>([]);
  const [userId, setUserId] = useState<number | null>(() => Number(localStorage.getItem(STORAGE_KEY)) || null);
  const [me, setMe] = useState<Me | null>(null);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [page, setPage] = useState<Page | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [us, rs] = await Promise.all([api<User[]>(null, '/users'), api<Resource[]>(null, '/resources')]);
      setUsers(us);
      setResources(rs);
      if (!userId || !us.some((u) => u.id === userId)) { setMe(null); return; }
      const m = await api<Me>(userId, '/me');
      setMe(m);
      setReservations(await api<Reservation[]>(userId, '/reservations'));
      setHistory(m.user.role === 'manager' ? await api<HistoryEntry[]>(userId, '/history') : []);
    } catch (e) {
      toast(false, `Le serveur ne répond pas (${(e as Error).message}). Vérifiez que l’API est lancée.`);
    }
  }, [userId, toast]);

  useEffect(() => { refresh(); }, [refresh]);

  function choose(id: number | null) {
    if (id) localStorage.setItem(STORAGE_KEY, String(id)); else localStorage.removeItem(STORAGE_KEY);
    setUserId(id);
    setPage(null);
  }

  if (!me) return <Picker users={users} onChoose={choose} />;

  const manager = me.user.role === 'manager';
  const current: Page = page ?? (manager ? 'queue' : 'book');
  const pendingCount = reservations.filter((r) => r.status === 'pending').length;
  const upcomingCount = reservations.filter((r) => (r.status === 'pending' || r.status === 'confirmed') && r.end_ms > Date.now()).length;
  const tabs: { id: Page; label: string; count?: number }[] = manager
    ? [
      { id: 'queue', label: 'À traiter', count: pendingCount },
      { id: 'all', label: 'Réservations' },
      { id: 'resources', label: 'Ressources' },
      { id: 'users', label: 'Utilisateurs' },
      { id: 'history', label: 'Historique' },
    ]
    : [
      { id: 'book', label: 'Réserver' },
      { id: 'mine', label: 'Mes réservations', count: upcomingCount },
    ];

  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6">
          <Brand />
          <div className="flex items-center gap-3">
            <Initials name={me.user.name} />
            <div className="text-[14px] leading-tight">
              <p className="font-semibold">{me.user.name}</p>
              <RoleTag role={me.user.role} />
            </div>
            <button onClick={() => choose(null)} className="ml-1 rounded-lg px-2 py-1 text-[14px] font-semibold text-ink-2 underline-offset-4 hover:text-ink hover:underline">
              Changer
            </button>
          </div>
        </div>
        <nav aria-label="Navigation principale" className="mx-auto mt-3 max-w-4xl overflow-x-auto px-4 sm:px-6">
          <ul className="flex gap-1">
            {tabs.map((t) => (
              <li key={t.id}>
                <button aria-current={current === t.id ? 'page' : undefined} onClick={() => setPage(t.id)}
                  className={`flex items-center gap-2 whitespace-nowrap border-b-[3px] px-3 pb-3 pt-1 text-[15px] font-semibold transition-colors
                    ${current === t.id ? 'border-ink text-ink' : 'border-transparent text-ink-2 hover:text-ink'}`}>
                  {t.label}
                  {t.count ? (
                    <span className={`rounded-full px-1.5 font-mono text-[12px] ${t.id === 'queue' ? 'bg-marker text-ink' : 'bg-line text-ink'}`}>{t.count}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        {current === 'book' && <Book me={me} resources={resources} onBooked={() => { refresh(); setPage('mine'); }} />}
        {current === 'mine' && <MyReservations me={me} reservations={reservations} resources={resources} onChange={refresh} onBook={() => setPage('book')} />}
        {current === 'queue' && <Queue me={me.user} users={users} resources={resources} reservations={reservations} onChange={refresh} />}
        {current === 'all' && <AllReservations me={me.user} users={users} resources={resources} reservations={reservations} />}
        {current === 'resources' && <Resources me={me.user} resources={resources} onChange={refresh} />}
        {current === 'users' && <Users me={me.user} users={users} onChange={refresh} />}
        {current === 'history' && <History history={history} users={users} resources={resources} reservations={reservations} />}
      </main>
    </div>
  );
}

function Brand() {
  return (
    <p className="flex items-baseline gap-2">
      <span className="text-[22px] font-extrabold tracking-tight">Créneaux</span>
      <span className="hidden text-[14px] text-ink-2 sm:inline">salles et matériel de l’école</span>
    </p>
  );
}

/** Pas d'authentification (hors périmètre) : on choisit qui l'on est, comme une démonstration. */
function Picker({ users, onChoose }: { users: User[]; onChoose: (id: number) => void }) {
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <Brand />
      <h1 className="mt-8 text-[30px] font-extrabold leading-tight tracking-tight">Qui êtes-vous ?</h1>
      <p className="mt-2 text-[16px] text-ink-2">Choisissez un profil de démonstration. Ce que vous voyez dépend du rôle.</p>
      <ul className="mt-6 space-y-2">
        {users.map((u) => (
          <li key={u.id}>
            <button onClick={() => onChoose(u.id)}
              className="flex w-full items-center gap-4 rounded-xl border-2 border-line bg-white p-4 text-left transition-colors hover:border-ink">
              <Initials name={u.name} size="lg" />
              <span className="flex-1">
                <span className="block text-[17px] font-bold">{u.name}</span>
                <span className="text-[14px] text-ink-2">
                  {u.role === 'manager' ? 'Valide les demandes, gère les ressources et les rôles'
                    : u.role === 'teacher' ? 'Réserve jusqu’à 5 créneaux, salles de TP comprises'
                      : 'Réserve jusqu’à 2 créneaux'}
                </span>
              </span>
              <span className="sr-only">{ROLE_LABEL[u.role]}</span>
              <span aria-hidden className="text-[20px] text-ink-2">→</span>
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
