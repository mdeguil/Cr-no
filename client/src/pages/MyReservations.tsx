import { useState } from 'react';
import { api, downloadCsv, type Me, type Reservation, type Resource } from '../api';
import { CANCEL_DEADLINE_MS, fmtDateTime, fmtDuration, fmtHours } from '../time';
import { Button, ConfirmDialog, Empty, PageTitle, StatusBadge, useToast } from '../ui';
import { QuotaMeter } from './Book';

export function MyReservations({ me, reservations, resources, onChange, onBook }: {
  me: Me; reservations: Reservation[]; resources: Resource[]; onChange: () => void; onBook: () => void;
}) {
  const toast = useToast();
  const [toCancel, setToCancel] = useState<Reservation | null>(null);
  const now = Date.now();
  const name = (id: number) => resources.find((r) => r.id === id)?.name ?? 'Ressource supprimée';

  const isLive = (r: Reservation) => (r.status === 'pending' || r.status === 'confirmed') && r.end_ms > now;
  const upcoming = reservations.filter(isLive).sort((a, b) => a.start_ms - b.start_ms);
  const past = reservations.filter((r) => !isLive(r)).sort((a, b) => b.start_ms - a.start_ms);

  async function cancel() {
    if (!toCancel) return;
    const r = toCancel;
    setToCancel(null);
    try {
      await api(`/reservations/${r.id}/cancel`, 'POST');
      toast(true, `Réservation annulée : ${name(r.resource_id)}, ${fmtDateTime(r.start_ms)}.`);
      onChange();
    } catch (e) {
      toast(false, (e as Error).message);
    }
  }

  return (
    <>
      <PageTitle title="Mes réservations" action={<QuotaMeter me={me} />} />

      <h2 className="mb-3 text-[19px] font-bold">À venir</h2>
      {upcoming.length === 0 ? (
        <Empty title="Aucune réservation à venir.">
          <Button className="mt-3" onClick={onBook}>Réserver un créneau</Button>
        </Empty>
      ) : (
        <ul className="space-y-3">
          {upcoming.map((r) => {
            const deadline = r.start_ms - CANCEL_DEADLINE_MS;
            const cancellable = now <= deadline;
            return (
              <li key={r.id} className="flex flex-wrap items-start gap-4 rounded-xl border border-line bg-white p-4 sm:flex-nowrap sm:items-center">
                <DateTile ms={r.start_ms} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[17px] font-bold">{name(r.resource_id)}</p>
                    <StatusBadge status={r.status} />
                  </div>
                  <p className="mt-0.5 font-mono text-[15px]">
                    {fmtHours(r.start_ms, r.end_ms)} <span className="font-sans text-ink-2">· {fmtDuration(r.end_ms - r.start_ms)}</span>
                  </p>
                  <p className="mt-1 text-[14px] text-ink-2">
                    {r.status === 'pending' && 'En attente de validation par un gestionnaire. '}
                    {cancellable
                      ? <>Annulable jusqu’au <span className="font-mono">{fmtDateTime(deadline)}</span>.</>
                      : 'Annulation fermée : le créneau commence dans moins de 24 h.'}
                  </p>
                </div>
                {cancellable && <Button variant="danger" onClick={() => setToCancel(r)}>Annuler</Button>}
              </li>
            );
          })}
        </ul>
      )}

      <div className="mb-3 mt-10 flex items-center justify-between gap-3">
        <h2 className="text-[19px] font-bold">Passées, annulées ou refusées</h2>
        {reservations.length > 0 && (
          <Button variant="ghost" onClick={() => downloadCsv().catch((e) => toast(false, e.message))}>Exporter en CSV</Button>
        )}
      </div>
      {past.length === 0 ? (
        <p className="text-[15px] text-ink-2">Rien pour l’instant.</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-white">
          {past.map((r) => (
            <li key={r.id} className="px-4 py-3 text-[15px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span><strong>{name(r.resource_id)}</strong> <span className="font-mono text-ink-2">{fmtDateTime(r.start_ms)}</span></span>
                <StatusBadge status={r.status} />
              </div>
              {r.status === 'rejected' && (
                <p className="mt-1 text-[14px] text-ink-2">
                  {r.reason
                    ? <>Motif du refus : <q className="text-ink">{r.reason}</q></>
                    : 'Refusée sans motif précisé.'}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog open={toCancel !== null} title="Annuler cette réservation ?" confirmLabel="Annuler la réservation"
        cancelLabel="Garder" danger onConfirm={cancel} onClose={() => setToCancel(null)}>
        {toCancel && (
          <p>
            <strong className="text-ink">{name(toCancel.resource_id)}</strong>, {fmtDateTime(toCancel.start_ms)}.
            {' '}Le créneau sera libéré pour les autres. Cette action ne peut pas être défaite.
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}

/** Tuile de calendrier : le jour se lit en premier, comme sur un agenda papier. */
export function DateTile({ ms }: { ms: number }) {
  const d = new Date(ms);
  return (
    <div className="grid w-14 shrink-0 overflow-hidden rounded-lg border border-line text-center">
      <span className="bg-ink py-0.5 text-[11px] font-bold uppercase tracking-wider text-white">
        {d.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '')}
      </span>
      <span className="py-1 font-mono text-[22px] font-bold leading-none">{d.getDate()}</span>
      <span className="pb-1 text-[11px] text-ink-2">{d.toLocaleDateString('fr-FR', { weekday: 'short' })}</span>
    </div>
  );
}
