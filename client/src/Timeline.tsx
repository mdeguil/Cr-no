import type { Busy } from './api';
import { fmtHours } from './time';

const HOUR = 3600_000;

/**
 * Réglette horaire d'une journée (0 h → 24 h) pour une ressource.
 * Hachuré : déjà pris. Contour : vos propres réservations. Surligné : le créneau que vous êtes en train de demander,
 * rouge hachuré s'il chevauche. Purement visuelle (aria-hidden) : la liste texte sous la réglette porte l'information.
 */
export function Timeline({ dayStart, dayEnd, busy, proposal, conflict, now }: {
  dayStart: number; dayEnd: number; busy: Busy[];
  proposal: { start: number; end: number } | null; conflict: boolean; now: number;
}) {
  const span = dayEnd - dayStart; // 23 h ou 25 h les jours de changement d'heure
  const pos = (t: number) => Math.min(100, Math.max(0, ((t - dayStart) / span) * 100));
  const box = (s: number, e: number) => ({ left: `${pos(s)}%`, width: `${Math.max(pos(e) - pos(s), 0.6)}%` });
  const hours = Math.round(span / HOUR);
  const others = busy.filter((b) => !b.mine);
  const mine = busy.filter((b) => b.mine);

  return (
    <div>
      <div aria-hidden className="relative">
        <div className="relative h-14 overflow-hidden rounded-lg border border-line bg-paper">
          {Array.from({ length: hours - 1 }, (_, i) => (
            <span key={i} className={`absolute inset-y-0 w-px ${(i + 1) % 6 === 0 ? 'bg-ink/25' : 'bg-line'}`}
              style={{ left: `${((i + 1) / hours) * 100}%` }} />
          ))}
          {now > dayStart && now < dayEnd && (
            <span className="absolute inset-y-0 w-0.5 bg-no/70" style={{ left: `${pos(now)}%` }} />
          )}
          {others.map((b, i) => (
            <span key={`o${i}`} className="hatch absolute inset-y-2 rounded" style={box(b.start_ms, b.end_ms)} />
          ))}
          {mine.map((b, i) => (
            <span key={`m${i}`} className="absolute inset-y-2 rounded border-2 border-ink bg-white" style={box(b.start_ms, b.end_ms)} />
          ))}
          {proposal && proposal.end > dayStart && proposal.start < dayEnd && (
            <span
              className={`absolute inset-y-1 rounded-md border-2 ${conflict ? 'hatch-conflict border-no' : 'border-marker-edge bg-marker'}`}
              style={box(proposal.start, proposal.end)}
            />
          )}
          {proposal && proposal.end > dayEnd && (
            <span className="absolute inset-y-0 right-1 grid place-items-center font-mono text-[13px] font-bold">→</span>
          )}
        </div>
        <div className="relative mt-1 h-5 font-mono text-[12px] text-ink-2">
          {Array.from({ length: Math.floor(hours / 3) + 1 }, (_, i) => i * 3).map((h) => (
            <span key={h} className={`absolute -translate-x-1/2 ${h % 6 !== 0 ? 'hidden sm:block' : ''} first:translate-x-0 last:-translate-x-full`}
              style={{ left: `${(h / hours) * 100}%` }}>
              {String(h).padStart(2, '0')}h
            </span>
          ))}
        </div>
      </div>

      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-2" aria-label="Légende">
        <li className="flex items-center gap-1.5"><span className="hatch inline-block h-3 w-5 rounded-sm" />Déjà pris</li>
        <li className="flex items-center gap-1.5"><span className="inline-block h-3 w-5 rounded-sm border-2 border-ink bg-white" />Vos réservations</li>
        <li className="flex items-center gap-1.5"><span className="inline-block h-3 w-5 rounded-sm border-2 border-marker-edge bg-marker" />Votre demande</li>
      </ul>

      <div className="mt-3 text-[15px]">
        {busy.length === 0 ? (
          <p className="text-ok">Ressource libre toute la journée.</p>
        ) : (
          <>
            <p className="font-semibold">Déjà occupé ce jour-là :</p>
            <ul className="mt-1 space-y-0.5 font-mono text-[14px]">
              {busy.map((b, i) => (
                <li key={i}>
                  {fmtHours(b.start_ms, b.end_ms)}
                  <span className="font-sans text-ink-2"> · {b.mine ? 'votre réservation' : b.status === 'pending' ? 'demande en attente' : 'réservé'}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
