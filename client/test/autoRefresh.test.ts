import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIN_GAP_MS, REFRESH_INTERVAL_MS, startAutoRefresh } from '../src/autoRefresh';

/** Faux document et fausse fenêtre : de simples EventTarget, la visibilité se règle à la main. */
function setup() {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  const win = new EventTarget();
  const refresh = vi.fn();
  const stop = startAutoRefresh(refresh, { doc, win });
  const show = () => { doc.visibilityState = 'visible'; doc.dispatchEvent(new Event('visibilitychange')); };
  const hide = () => { doc.visibilityState = 'hidden'; doc.dispatchEvent(new Event('visibilitychange')); };
  const focus = () => win.dispatchEvent(new Event('focus'));
  return { doc, refresh, stop, show, hide, focus };
}

beforeEach(() => {
  // Horloge simulée : setInterval et Date avancent seulement quand le test le décide.
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(Date.parse('2026-12-16T10:00:00Z'));
});
afterEach(() => { vi.useRealTimers(); });

describe('startAutoRefresh', () => {
  it('valeurs annoncées : toutes les 30 s, 2 s au moins entre deux rechargements', () => {
    // Les autres tests utilisent ces constantes : sans ce test, les changer passerait inaperçu.
    expect(REFRESH_INTERVAL_MS).toBe(30_000);
    expect(MIN_GAP_MS).toBe(2_000);
  });
  it('recharge toutes les 30 s tant que la page est visible', () => {
    const { refresh } = setup();
    vi.advanceTimersByTime(REFRESH_INTERVAL_MS - 1);
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(REFRESH_INTERVAL_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
  it('page cachée (autre onglet, fenêtre réduite) : aucun rechargement périodique', () => {
    const { refresh, hide } = setup();
    hide();
    vi.advanceTimersByTime(5 * REFRESH_INTERVAL_MS);
    expect(refresh).not.toHaveBeenCalled();
  });
  it('retour sur la page : rechargement immédiat', () => {
    const { refresh, hide, show } = setup();
    vi.advanceTimersByTime(MIN_GAP_MS);
    hide();
    expect(refresh).not.toHaveBeenCalled();
    show();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it('retour sur la fenêtre (focus) : rechargement immédiat', () => {
    const { refresh, focus } = setup();
    vi.advanceTimersByTime(MIN_GAP_MS);
    focus();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it('focus et visibilité presque en même temps : un seul rechargement', () => {
    const { refresh, hide, show, focus } = setup();
    vi.advanceTimersByTime(MIN_GAP_MS);
    hide();
    show();
    focus();
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(MIN_GAP_MS);
    focus();
    expect(refresh).toHaveBeenCalledTimes(2);
  });
  it('juste après le démarrage (le premier chargement vient d’avoir lieu) : pas de doublon', () => {
    const { refresh, focus } = setup();
    vi.advanceTimersByTime(MIN_GAP_MS - 1);
    focus();
    expect(refresh).not.toHaveBeenCalled();
  });
  it('arrêté : plus aucun rechargement, ni périodique ni sur événement', () => {
    const { refresh, stop, show, focus } = setup();
    stop();
    vi.advanceTimersByTime(5 * REFRESH_INTERVAL_MS);
    show();
    focus();
    expect(refresh).not.toHaveBeenCalled();
  });
});
