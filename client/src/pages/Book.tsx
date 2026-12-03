import { useEffect, useMemo, useState } from 'react';
import { api, type Busy, type Me, type Resource } from '../api';
import { Timeline } from '../Timeline';
import {
  addMinutes, buildSlot, fmtDuration, fmtHours, fmtLongDay, localIso, overlaps, slotProblem, todayDate,
} from '../time';
import { Button, Panel, PageTitle, useToast } from '../ui';

const QUICK_DURATIONS = [60, 120, 180];

export function Book({ me, resources, onBooked }: { me: Me; resources: Resource[]; onBooked: () => void }) {
  const toast = useToast();
  const allowed = resources.filter((r) => r.active && (!r.teacher_only || me.user.role === 'teacher'));
  const hiddenTp = resources.some((r) => r.teacher_only) && me.user.role !== 'teacher';

  const [resourceId, setResourceId] = useState<number | null>(null);
  const [date, setDate] = useState(todayDate());
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('10:00');
  const [busy, setBusy] = useState<Busy[]>([]);
  const [sending, setSending] = useState(false);
  const [reload, setReload] = useState(0);
  const now = Date.now();

  const resource = allowed.find((r) => r.id === resourceId) ?? null;
  const dayStart = Date.parse(localIso(date, '00:00'));
  const dayEnd = Date.parse(localIso(date, '00:00', 1));

  // Une fin avant le début signifie « le lendemain » : c'est ainsi qu'on réserve à cheval sur minuit.
  const slot = useMemo(() => buildSlot(date, start, end), [date, start, end]);
  const nextDay = slot?.nextDay ?? false;

  useEffect(() => {
    // On vide d'abord : sinon, pendant le chargement (ou si la requête échoue), on comparerait
    // le créneau aux occupations de la ressource précédente.
    setBusy([]);
    if (!resourceId || !date) return;
    // Fenêtre élargie à la veille et au lendemain : un créneau à cheval sur minuit doit aussi être vu.
    const from = encodeURIComponent(localIso(date, '00:00', -1));
    const to = encodeURIComponent(localIso(date, '00:00', 2));
    let alive = true;
    api<Busy[]>(me.user.id, `/resources/${resourceId}/busy?from=${from}&to=${to}`)
      .then((b) => alive && setBusy(b))
      .catch((e) => toast(false, e.message));
    return () => { alive = false; };
  }, [resourceId, date, me.user.id, reload, toast]);

  const busyToday = busy.filter((b) => b.end_ms > dayStart && b.start_ms < dayEnd);
  const clash = slot ? busy.find((b) => overlaps(slot, { start: b.start_ms, end: b.end_ms })) : undefined;
  const quotaFull = me.active >= me.quota;

  // Un seul message, le plus utile, pour dire ce qui bloque l'envoi.
  let problem: string | null = null;
  if (quotaFull) problem = `Vous avez déjà ${me.quota} réservations en cours, le maximum pour votre rôle. Annulez-en une ou attendez qu'elle soit passée.`;
  else if (!resource) problem = 'Choisissez une ressource.';
  else if (!slot) problem = 'Indiquez la date et les heures.';
  else {
    // D'abord la forme du créneau (mêmes règles que le serveur), ensuite le chevauchement.
    problem = slotProblem(slot, start, now);
    if (!problem && clash) {
      problem = `Ce créneau chevauche ${clash.mine ? 'une de vos réservations' : 'une réservation existante'} (${fmtHours(clash.start_ms, clash.end_ms)}).`;
    }
  }

  async function submit() {
    if (problem || !slot || !resource) return;
    setSending(true);
    try {
      await api(me.user.id, '/reservations', 'POST', { resourceId: resource.id, start: slot.startIso, end: slot.endIso });
      toast(true, resource.requires_validation
        ? `Demande envoyée pour ${resource.name}. Elle attend la validation d'un gestionnaire.`
        : `Réservé : ${resource.name}, ${fmtLongDay(slot.start)}, ${fmtHours(slot.start, slot.end)}.`);
      onBooked(); // l'interface bascule sur « Mes réservations », où la nouvelle réservation apparaît
    } catch (e) {
      toast(false, (e as Error).message);
      setReload((n) => n + 1); // quelqu'un a pu réserver entre-temps : on rafraîchit la réglette
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <PageTitle title="Réserver" hint="Choisissez une salle ou du matériel, puis un créneau libre."
        action={<QuotaMeter me={me} />} />

      <div className="space-y-5">
        <Step n={1} title="Quoi ?">
          <fieldset>
            <legend className="sr-only">Ressource</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {allowed.map((r) => (
                <label key={r.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-lg border-2 bg-white p-4 transition-colors
                    has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ink
                    ${r.id === resourceId ? 'border-ink' : 'border-line hover:border-ink-2'}`}>
                  <input type="radio" name="resource" className="sr-only" checked={r.id === resourceId} onChange={() => setResourceId(r.id)} />
                  <KindIcon kind={r.kind} />
                  <span className="flex-1">
                    <span className="block text-[17px] font-bold">{r.name}</span>
                    <span className="mt-1 block text-[14px] text-ink-2">
                      {r.requires_validation ? 'Sur validation d’un gestionnaire' : 'Confirmée immédiatement'}
                      {r.teacher_only ? ' · enseignants' : ''}
                    </span>
                  </span>
                  <span aria-hidden className={`mt-1 grid size-5 place-items-center rounded-full border-2 ${r.id === resourceId ? 'border-ink bg-ink' : 'border-line'}`}>
                    {r.id === resourceId && <span className="size-2 rounded-full bg-white" />}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {hiddenTp && <p className="mt-3 text-[14px] text-ink-2">Les salles de TP sont réservées aux enseignants et n’apparaissent pas ici.</p>}
        </Step>

        <Step n={2} title="Quand ?">
          <div className="flex flex-wrap items-end gap-4">
            <Field label="Date">
              <input type="date" value={date} min={todayDate()} onChange={(e) => setDate(e.target.value)} className={INPUT} />
            </Field>
            <Field label="De">
              <input type="time" step={900} value={start} onChange={(e) => setStart(e.target.value)} className={`${INPUT} font-mono`} />
            </Field>
            <Field label="À">
              <input type="time" step={900} value={end} onChange={(e) => setEnd(e.target.value)} className={`${INPUT} font-mono`} />
            </Field>
            <div className="flex gap-1.5 pb-1" role="group" aria-label="Durée rapide">
              {QUICK_DURATIONS.map((m) => (
                <button key={m} type="button" onClick={() => setEnd(addMinutes(start, m))}
                  className="rounded-full border border-line bg-white px-3 py-1.5 text-[14px] font-semibold hover:border-ink-2">
                  {m / 60} h
                </button>
              ))}
            </div>
          </div>
          {slot && slot.end > slot.start && (
            <p className="mt-3 text-[15px]">
              Durée <strong className="font-mono">{fmtDuration(slot.end - slot.start)}</strong>
              {nextDay && <span className="ml-2 rounded bg-marker px-1.5 py-0.5 text-[13px] font-semibold">se termine le lendemain</span>}
            </p>
          )}
          {slot && (slot.shiftedStart || slot.shiftedEnd) && (
            <p className="mt-2 text-[14px] text-wait">
              Changement d’heure ce jour-là : {slot.shiftedStart ? start : end} n’existe pas et devient{' '}
              <span className="font-mono">{(slot.shiftedStart ? slot.startIso : slot.endIso).slice(11, 16)}</span>.
            </p>
          )}

          <div className="mt-5">
            {resource ? (
              <Timeline dayStart={dayStart} dayEnd={dayEnd} busy={busyToday} now={now}
                proposal={slot && slot.end > slot.start ? slot : null} conflict={Boolean(clash)} />
            ) : (
              <p className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-[15px] text-ink-2">
                Choisissez une ressource pour voir ses créneaux libres.
              </p>
            )}
          </div>
        </Step>

        <Step n={3} title="Vérifier et envoyer">
          {resource && slot && !problem ? (
            <div className="rounded-lg bg-paper px-4 py-3 text-[16px]">
              <p><strong>{resource.name}</strong></p>
              <p className="mt-0.5">{fmtLongDay(slot.start)}</p>
              <p className="mt-0.5 font-mono">{fmtHours(slot.start, slot.end)} <span className="font-sans text-ink-2">({fmtDuration(slot.end - slot.start)})</span></p>
              <p className="mt-2 text-[14px] text-ink-2">
                {resource.requires_validation
                  ? 'Un gestionnaire doit valider cette demande. Le créneau vous est réservé en attendant.'
                  : 'La réservation sera confirmée immédiatement.'}
                {' '}Annulation possible jusqu’à 24 h avant le début.
              </p>
            </div>
          ) : (
            <p role="status" className={`rounded-lg px-4 py-3 text-[15px] ${clash || quotaFull ? 'bg-no-bg text-no' : 'bg-paper text-ink-2'}`}>{problem}</p>
          )}
          <Button className="mt-4 w-full sm:w-auto" disabled={Boolean(problem) || sending} onClick={submit}>
            {sending ? 'Envoi…' : resource?.requires_validation ? 'Envoyer la demande' : 'Réserver'}
          </Button>
        </Step>
      </div>
    </>
  );
}

const INPUT = 'mt-1 block min-h-11 rounded-lg border border-line bg-white px-3 text-[16px] focus:border-ink';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block text-[14px] font-semibold text-ink-2">{label}{children}</label>;
}

/** Étapes 1 → 2 → 3 : la numérotation reflète un ordre réel de saisie. */
function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <Panel className="p-5 sm:p-6">
      <h2 className="mb-4 flex items-center gap-3 text-[19px] font-bold">
        <span aria-hidden className="grid size-7 place-items-center rounded-full border-2 border-ink font-mono text-[14px]">{n}</span>
        {title}
      </h2>
      {children}
    </Panel>
  );
}

export function QuotaMeter({ me }: { me: Me }) {
  const left = Math.max(me.quota - me.active, 0);
  return (
    <div className="text-right" aria-label={`${me.active} réservations en cours sur ${me.quota} autorisées`}>
      <div aria-hidden className="flex justify-end gap-1">
        {Array.from({ length: me.quota }, (_, i) => (
          <span key={i} className={`h-2.5 w-6 rounded-full ${i < me.active ? 'bg-ink' : 'border border-ink/40 bg-white'}`} />
        ))}
      </div>
      <p className="mt-1 text-[13px] text-ink-2">
        {left === 0 ? 'Quota atteint' : `Encore ${left} réservation${left > 1 ? 's' : ''} possible${left > 1 ? 's' : ''}`}
      </p>
    </div>
  );
}

function KindIcon({ kind }: { kind: 'room' | 'equipment' }) {
  return (
    <span aria-hidden className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-md bg-paper text-ink">
      {kind === 'room' ? (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M2 21h20M12 12h.01" /></svg>
      ) : (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="12" rx="2" /><path d="M8 21h8M12 17v4" /></svg>
      )}
    </span>
  );
}
