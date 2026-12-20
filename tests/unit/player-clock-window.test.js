import { describe, it, expect, vi, afterEach } from 'vitest';
import { SEED_CATALOG, filterProducts } from '../../src/data/catalog.js';
import { PLAYLIST_TRACKS } from '../../src/data/playlist.js';
import { formatClockTime, createClockController } from '../../src/state/clock.js';
import {
  createPlayerState,
  transitionPlayer,
  createWindowManagerState,
  transitionWindow,
  createStartMenuState,
  transitionStartMenu,
  createNewsletterState,
  transitionNewsletter,
} from '../../src/fsm/index.js';

describe('T1 — Player, Window, Start Menu, Clock, Newsletter & Search (TC-06 to TC-14)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('TC-06, TC-07, TC-08: operates on 8-track playlist with play/pause, select #03, and wrap-around', () => {
    expect(PLAYLIST_TRACKS).toHaveLength(8);
    expect(PLAYLIST_TRACKS[0].title).toBe('in my bag');
    expect(PLAYLIST_TRACKS[2].title).toBe('internet angel');
    expect(PLAYLIST_TRACKS[7].title).toBe('pixel heart');

    let state = createPlayerState({ trackIndex: 1, trackCount: PLAYLIST_TRACKS.length });
    state = transitionPlayer(state, { type: 'CLICK' }).state;
    expect(state.status).toBe('playing');

    state = transitionPlayer(state, { type: 'SELECT_TRACK', trackIndex: 2 }).state;
    expect(PLAYLIST_TRACKS[state.trackIndex].title).toBe('internet angel');
    expect(state.progressPct).toBe(0);

    state = transitionPlayer(state, { type: 'SELECT_TRACK', trackIndex: 7 }).state;
    state = transitionPlayer(state, { type: 'NEXT_TRACK' }).state;
    expect(state.trackIndex).toBe(0);

    state = transitionPlayer(state, { type: 'PREV_TRACK' }).state;
    expect(state.trackIndex).toBe(7);
  });

  it('TC-09, TC-10, TC-11: manages window minimize/restore/close and Start Menu Escape', () => {
    let mgr = createWindowManagerState();
    mgr = transitionWindow(mgr, { type: 'CLICK_MINIMIZE', windowId: 'new-message' }).state;
    expect(mgr.windows['new-message']).toBe('minimized');
    mgr = transitionWindow(mgr, { type: 'CLICK_TASKBAR', windowId: 'new-message' }).state;
    expect(mgr.windows['new-message']).toBe('open');
    mgr = transitionWindow(mgr, { type: 'CLICK_CLOSE', windowId: 'new-message' }).state;
    expect(mgr.windows['new-message']).toBe('closed');
    expect(mgr.windows['new-arrivals']).toBe('open');

    let menu = createStartMenuState();
    menu = transitionStartMenu(menu, { type: 'CLICK' }).state;
    expect(menu.status).toBe('open');
    const esc = transitionStartMenu(menu, { type: 'ESCAPE' });
    expect(esc.state.status).toBe('closed');
    expect(esc.effects).toContainEqual({ type: 'FOCUS_TRIGGER' });
  });

  it('TC-12: formats 12-hour HH:MM AM/PM clock and clears interval on stop()', () => {
    expect(formatClockTime(new Date(2026, 0, 1, 0, 5))).toBe('12:05 AM');
    expect(formatClockTime(new Date(2026, 0, 1, 12, 30))).toBe('12:30 PM');
    expect(formatClockTime(new Date(2026, 0, 1, 21, 7))).toBe('09:07 PM');

    vi.useFakeTimers();
    const onTick = vi.fn();
    const clock = createClockController(onTick, 1000);
    clock.start();
    expect(onTick).toHaveBeenCalledTimes(1);
    expect(clock.isRunning()).toBe(true);

    vi.advanceTimersByTime(3000);
    expect(onTick).toHaveBeenCalledTimes(4);

    clock.stop();
    expect(clock.isRunning()).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(onTick).toHaveBeenCalledTimes(4);
  });

  it('TC-13: validates newsletter email submissions', () => {
    const bad = transitionNewsletter(createNewsletterState(), { type: 'SUBMIT', email: 'bad@' }).state;
    expect(bad.status).toBe('error');

    const submitting = transitionNewsletter(createNewsletterState(), { type: 'SUBMIT', email: 'vip@dollhouse.ke' }).state;
    expect(submitting.status).toBe('submitting');
    const done = transitionNewsletter(submitting, { type: 'SUCCESS' }).state;
    expect(done.status).toBe('subscribed');
    expect(done.email).toBe('');
  });

  it('TC-14: filters 12-SKU catalog case-insensitively and handles empty & unmatched queries', () => {
    const all = filterProducts(SEED_CATALOG, '');
    expect(all).toHaveLength(12);

    const starlet = filterProducts(SEED_CATALOG, '  STARLET  ');
    expect(starlet.length).toBe(1);
    expect(starlet[0].sku).toBe('BAG-001');

    const none = filterProducts(SEED_CATALOG, 'xyznonexistent');
    expect(none).toHaveLength(0);

    const xss = filterProducts(SEED_CATALOG, '<script>alert(1)</script>');
    expect(xss).toHaveLength(0);
  });
});
