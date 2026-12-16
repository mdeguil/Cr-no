import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  api, ApiError, hasSession, login, logout, onSessionExpired,
  type HistoryEntry, type Me, type Reservation, type Resource, type User,
} from './api';
import { startAutoRefresh } from './autoRefresh';
import { AllReservations, History, Resources, Users } from './pages/Admin';
import { Book } from './pages/Book';
import { MyReservations } from './pages/MyReservations';
import { Queue } from './pages/Queue';
import { Button, Initials, RoleTag, ToastProvider, useToast } from './ui';

type Page = 'book' | 'mine' | 'queue' | 'all' | 'resources' | 'users' | 'history';

export default function App() {
  return <ToastProvider><Shell /></ToastProvider>;
}

function Shell() {
  const toast = useToast();
  const [users, setUsers] = useState<User[]>([]);
  const [resources, setResources] = useState<Resource[]>([]);
  const [signedIn, setSignedIn] = useState(hasSession);
  const [notice, setNotice] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [page, setPage] = useState<Page | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Numéro de session : incrémenté à chaque connexion et déconnexion. Une réponse arrivée après coup
  // (chargement lancé par le compte précédent) est ignorée au lieu de réafficher ses données.
  const session = useRef(0);
  // Numéro de chargement : avec le rechargement automatique, deux chargements peuvent se croiser.
  // Seul le plus récent est appliqué, une réponse plus ancienne arrivée après lui est ignorée.
  const loadSeq = useRef(0);

  const signOut = useCallback((message: string | null) => {
    session.current++;
    logout();
    setSignedIn(false);
    setNotice(message);
    setMe(null); setUsers([]); setReservations([]); setHistory([]);
    setPage(null); setLoadError(null);
  }, []);

  // Jeton expiré ou refusé pendant l'utilisation : retour à la connexion, avec l'explication.
  useEffect(() => onSessionExpired(() => signOut('Votre session a expiré. Reconnectez-vous pour continuer.')), [signOut]);

  /** quiet : rechargement en arrière-plan, sans message d'erreur (on garde les données affichées). */
  const load = useCallback(async (quiet: boolean) => {
    if (!signedIn) return;
    const current = session.current;
    const seq = ++loadSeq.current;
    if (!quiet) setLoadError(null);
    try {
      const m = await api<Me>('/me');
      // La liste des comptes et l'historique ne sont servis qu'au gestionnaire.
      const manager = m.user.role === 'manager';
      const [rs, rv, us, hs] = await Promise.all([
        api<Resource[]>('/resources'),
        api<Reservation[]>('/reservations'),
        manager ? api<User[]>('/users') : [],
        manager ? api<HistoryEntry[]>('/history') : [],
      ]);
      if (current !== session.current) return; // session terminée pendant le chargement
      if (seq !== loadSeq.current) return; // un chargement plus récent a été lancé entre-temps
      // Tout est appliqué d'un coup : jamais le profil d'un compte avec les données d'un autre.
      setMe(m); setResources(rs); setReservations(rv); setUsers(us); setHistory(hs);
    } catch (e) {
      if (current !== session.current || seq !== loadSeq.current) return;
      if (e instanceof ApiError && e.status === 401) return; // déjà renvoyé à la connexion
      if (quiet) return;
      setLoadError((e as Error).message);
      toast(false, (e as Error).message);
    }
  }, [signedIn, toast]);

  const refresh = useCallback(() => load(false), [load]);

  useEffect(() => { refresh(); }, [refresh]);

  // Les demandes des autres comptes apparaissent sans F5 : toutes les 30 s et au retour sur la page.
  useEffect(() => {
    if (!signedIn) return;
    return startAutoRefresh(() => { load(true); }, { doc: document, win: window });
  }, [signedIn, load]);

  if (!signedIn) {
    return <Login notice={notice} onSignedIn={() => { session.current++; setNotice(null); setPage(null); setSignedIn(true); }} />;
  }
  if (!me) {
    // Chargement, ou échec autre qu'un 401 (serveur coupé, erreur 500) : toujours une issue.
    return (
      <main className="mx-auto max-w-md px-4 py-16">
        <Brand />
        {loadError ? (
          <>
            <p role="alert" className="mt-8 text-[17px]">Impossible de charger vos données : {loadError}</p>
            <div className="mt-4 flex gap-2">
              <Button onClick={refresh}>Réessayer</Button>
              <Button variant="secondary" onClick={() => signOut(null)}>Se déconnecter</Button>
            </div>
          </>
        ) : <p role="status" className="mt-8 text-ink-2">Chargement…</p>}
      </main>
    );
  }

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
            <button onClick={() => signOut(null)} className="ml-1 rounded-lg px-2 py-1 text-[14px] font-semibold text-ink-2 underline-offset-4 hover:text-ink hover:underline">
              Se déconnecter
            </button>
          </div>
        </div>
        <nav aria-label="Navigation principale" className="mx-auto mt-3 max-w-4xl overflow-x-auto px-4 sm:px-6">
          <ul className="flex gap-1">
            {tabs.map((t) => (
              <li key={t.id}>
                <button aria-current={current === t.id ? 'page' : undefined} onClick={() => { setPage(t.id); refresh(); }}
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
        {current === 'queue' && <Queue me={me.user} users={users} resources={resources} reservations={reservations} onChange={refresh} onShowAll={() => setPage('all')} />}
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

/** Connexion par identifiant et mot de passe. Le message d'erreur ne dit pas lequel des deux est faux. */
function Login({ notice, onSignedIn }: { notice: string | null; onSignedIn: () => void }) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      await login(name.trim(), password);
      onSignedIn();
    } catch (err) {
      setError((err as Error).message);
      setPassword('');
      passwordRef.current?.focus(); // on retape le mot de passe sans chercher le champ
    } finally {
      setSending(false);
    }
  }

  const field = 'block min-h-11 w-full rounded-lg border border-line bg-white px-3 text-[16px] text-ink focus:border-ink';
  return (
    <main className="mx-auto max-w-md px-4 py-16">
      <Brand />
      <h1 className="mt-8 text-[30px] font-extrabold leading-tight tracking-tight">Connexion</h1>
      <p className="mt-2 text-[16px] text-ink-2">Ce que vous pouvez faire dépend de votre rôle : étudiant·e, enseignant·e ou gestionnaire.</p>
      {notice && <p role="status" className="mt-6 rounded-lg border-2 border-marker bg-white p-3 text-[15px]">{notice}</p>}
      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        <label className="block text-[14px] font-semibold text-ink-2">Identifiant
          <input required autoFocus autoComplete="username" autoCapitalize="none" spellCheck={false}
            value={name} onChange={(e) => setName(e.target.value)} className={`mt-1 ${field}`} />
        </label>
        <label className="block text-[14px] font-semibold text-ink-2">Mot de passe
          <span className="relative mt-1 block">
            <input ref={passwordRef} required type={visible ? 'text' : 'password'} autoComplete="current-password"
              value={password} onChange={(e) => setPassword(e.target.value)} className={`${field} pr-24`} />
            {/* Le libellé dit l'action à venir ; pas d'aria-pressed en plus, qui ferait annoncer « Masquer, enfoncé ». */}
            <button type="button" onClick={() => setVisible((v) => !v)}
              aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
              className="absolute inset-y-0 right-1 my-1 rounded-md px-3 text-[14px] font-semibold text-ink-2 hover:text-ink">
              {visible ? 'Masquer' : 'Afficher'}
            </button>
          </span>
        </label>
        <p role="alert" className="min-h-6 text-[15px] font-semibold text-no">{error}</p>
        <Button type="submit" className="w-full" disabled={sending || !name.trim() || !password}>
          {sending ? 'Connexion…' : 'Se connecter'}
        </Button>
      </form>
      <p className="mt-8 text-[14px] text-ink-2">Comptes de démonstration : voir <code className="font-mono">TESTS.md</code> à la racine du dépôt.</p>
    </main>
  );
}
