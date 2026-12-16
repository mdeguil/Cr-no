// Rechargement automatique des données : sans lui, une demande créée par un autre compte n'apparaît
// qu'après F5 (le gestionnaire ne voyait pas la demande d'Alice). Indépendant de React, donc testable.

export const REFRESH_INTERVAL_MS = 30_000;
/** Écart minimal entre deux rechargements : focus et visibilité arrivent souvent ensemble. */
export const MIN_GAP_MS = 2_000;

export interface AutoRefreshTargets {
  /** En pratique `document` : on ne recharge que si la page est visible. */
  doc: EventTarget & { visibilityState: DocumentVisibilityState };
  /** En pratique `window` : le retour sur la fenêtre déclenche un rechargement. */
  win: EventTarget;
}

/**
 * Appelle refresh toutes les 30 s tant que la page est visible, et tout de suite quand on y revient
 * (onglet de nouveau affiché, fenêtre de nouveau active). On part du principe qu'un chargement vient
 * d'avoir lieu au démarrage. Renvoie la fonction d'arrêt.
 */
export function startAutoRefresh(refresh: () => void, { doc, win }: AutoRefreshTargets): () => void {
  let last = Date.now();
  const run = () => {
    if (doc.visibilityState !== 'visible') return;
    if (Date.now() - last < MIN_GAP_MS) return;
    last = Date.now();
    refresh();
  };
  const timer = setInterval(run, REFRESH_INTERVAL_MS);
  doc.addEventListener('visibilitychange', run);
  win.addEventListener('focus', run);
  return () => {
    clearInterval(timer);
    doc.removeEventListener('visibilitychange', run);
    win.removeEventListener('focus', run);
  };
}
