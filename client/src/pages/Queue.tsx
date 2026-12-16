import { useState } from 'react';
import { api, type Reservation, type Resource, type User } from '../api';
import { autoConfirmedNames, joinFr } from '../resources';
import { fmtDateTime, fmtDuration, fmtHours, fmtLongDay } from '../time';
import { Button, Empty, Initials, PageTitle, RoleTag, useToast } from '../ui';
import { DateTile } from './MyReservations';

/** Le travail principal du gestionnaire : traiter les demandes en attente, les plus proches d'abord. */
export function Queue({ me, users, resources, reservations, onChange, onShowAll }: {
  me: User; users: User[]; resources: Resource[]; reservations: Reservation[]; onChange: () => void; onShowAll: () => void;
}) {
  const toast = useToast();
  const [refusing, setRefusing] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const now = Date.now();
  const pending = reservations.filter((r) => r.status === 'pending').sort((a, b) => a.start_ms - b.start_ms);
  const resName = (id: number) => resources.find((r) => r.id === id)?.name ?? `Ressource ${id}`;
  const auto = autoConfirmedNames(resources);

  async function decide(r: Reservation, action: 'approve' | 'reject') {
    try {
      await api(`/reservations/${r.id}/${action}`, 'POST', action === 'reject' ? { reason: reason.trim() || 'Refus' } : undefined);
      toast(true, `${action === 'approve' ? 'Demande validée' : 'Demande refusée'} : ${resName(r.resource_id)}, ${fmtDateTime(r.start_ms)}.`);
      setRefusing(null);
      setReason('');
      onChange();
    } catch (e) {
      toast(false, (e as Error).message);
    }
  }

  return (
    <>
      <PageTitle title="Demandes à traiter"
        hint={pending.length === 0 ? undefined : `${pending.length} demande${pending.length > 1 ? 's' : ''} en attente, de la plus proche à la plus lointaine.`} />
      {pending.length === 0 ? (
        <Empty title="Aucune demande en attente.">Les nouvelles demandes apparaîtront ici.</Empty>
      ) : (
        <ul className="space-y-3">
          {pending.map((r) => {
            const who = users.find((u) => u.id === r.user_id);
            const started = r.start_ms <= now;
            return (
              <li key={r.id} className="rounded-xl border border-line bg-white p-4">
                <div className="flex flex-wrap items-start gap-4 sm:flex-nowrap">
                  <DateTile ms={r.start_ms} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[17px] font-bold">{resName(r.resource_id)}</p>
                    <p className="font-mono text-[15px]">
                      <span className="font-sans">{fmtLongDay(r.start_ms)}</span> · {fmtHours(r.start_ms, r.end_ms)}
                      <span className="font-sans text-ink-2"> ({fmtDuration(r.end_ms - r.start_ms)})</span>
                    </p>
                    {who && (
                      <p className="mt-2 flex items-center gap-2 text-[15px]">
                        <Initials name={who.name} /> {who.name} <RoleTag role={who.role} />
                      </p>
                    )}
                    {started && (
                      <p className="mt-2 text-[14px] font-semibold text-no">Le créneau a déjà commencé : la demande ne peut plus qu’être refusée.</p>
                    )}
                  </div>
                  {refusing !== r.id && (
                    <div className="flex w-full gap-2 sm:w-auto">
                      <Button className="flex-1 sm:flex-none" disabled={started} onClick={() => decide(r, 'approve')}>Valider</Button>
                      <Button className="flex-1 sm:flex-none" variant="danger" onClick={() => { setRefusing(r.id); setReason(''); }}>Refuser</Button>
                    </div>
                  )}
                </div>
                {refusing === r.id && (
                  <form className="mt-4 border-t border-line pt-4" onSubmit={(e) => { e.preventDefault(); decide(r, 'reject'); }}>
                    <label className="block text-[14px] font-semibold text-ink-2">
                      Motif du refus <span className="font-normal">(facultatif, montré au demandeur)</span>
                      <input autoFocus maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)}
                        placeholder="Ex. : salle en travaux ce jour-là"
                        className="mt-1 block min-h-11 w-full rounded-lg border border-line px-3 text-[16px] text-ink focus:border-ink" />
                    </label>
                    <div className="mt-3 flex flex-wrap justify-end gap-2">
                      <Button type="button" variant="secondary" onClick={() => setRefusing(null)}>Revenir</Button>
                      <Button type="submit" variant="danger">Confirmer le refus</Button>
                    </div>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {auto.length > 0 && (
        <p className="mt-6 text-[14px] text-ink-2">
          Les réservations de {joinFr(auto)} sont confirmées sans validation : elles n’arrivent pas ici.{' '}
          <button type="button" onClick={onShowAll} className="font-semibold text-ink underline underline-offset-2">
            Les retrouver dans Réservations
          </button>
        </p>
      )}
    </>
  );
}
