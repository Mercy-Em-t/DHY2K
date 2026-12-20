import { describe, it, expect } from 'vitest';
import {
  createAddToCartState,
  transitionAddToCart,
  getAddToCartView,
  createPlayerState,
  transitionPlayer,
  getPlayerButtonView,
  createPromoApplyState,
  transitionPromoApply,
  getPromoApplyView,
  createNewsletterState,
  transitionNewsletter,
  getNewsletterView,
  createStartMenuState,
  transitionStartMenu,
  getStartMenuView,
  VALID_WINDOW_IDS,
  resolveWindowId,
  createWindowManagerState,
  transitionWindow,
  getWindowView,
} from '../../src/fsm/index.js';

describe('T5 — Button & Window Finite State Machines', () => {
  describe('2.1 addToCartFSM', () => {
    it('transitions idle -> adding when inStock=true with ARIA busy & disabled view', () => {
      const s0 = createAddToCartState();
      expect(s0.status).toBe('idle');
      const { state: s1, effects } = transitionAddToCart(s0, { type: 'CLICK', inStock: true });
      expect(s1.status).toBe('adding');
      expect(effects).toContainEqual({ type: 'ADD_ITEM' });
      const view = getAddToCartView(s1);
      expect(view.label).toBe('adding...');
      expect(view.disabled).toBe(true);
      expect(view.ariaBusy).toBe(true);
    });

    it('transitions idle -> sold_out when inStock=false', () => {
      const { state: s1, effects } = transitionAddToCart(createAddToCartState(), { type: 'CLICK', inStock: false });
      expect(s1.status).toBe('sold_out');
      expect(effects).toEqual([]);
      const view = getAddToCartView(s1);
      expect(view.label).toBe('sold out');
      expect(view.disabled).toBe(true);
      expect(view.ariaBusy).toBe(false);
    });

    it('ignores double-clicks while adding', () => {
      const s1 = transitionAddToCart(createAddToCartState(), { type: 'CLICK', inStock: true }).state;
      const { state: s2, effects } = transitionAddToCart(s1, { type: 'CLICK', inStock: true });
      expect(s2.status).toBe('adding');
      expect(effects).toEqual([]);
    });

    it('transitions adding -> added with 1200ms timer, then TIMER_EXPIRED -> idle', () => {
      const s1 = transitionAddToCart(createAddToCartState(), { type: 'CLICK', inStock: true }).state;
      const { state: s2, effects } = transitionAddToCart(s1, { type: 'SUCCESS' });
      expect(s2.status).toBe('added');
      expect(effects).toContainEqual({ type: 'SCHEDULE_RESET', delayMs: 1200 });
      expect(getAddToCartView(s2)).toMatchObject({ label: 'added!', disabled: true, ariaBusy: false });

      const s3 = transitionAddToCart(s2, { type: 'TIMER_EXPIRED' }).state;
      expect(s3.status).toBe('idle');
      expect(getAddToCartView(s3)).toMatchObject({ label: 'add to cart', disabled: false, ariaBusy: false });
    });

    it('transitions adding -> error with 2000ms timer, then TIMER_EXPIRED -> idle', () => {
      const s1 = transitionAddToCart(createAddToCartState(), { type: 'CLICK', inStock: true }).state;
      const { state: s2, effects } = transitionAddToCart(s1, { type: 'FAIL' });
      expect(s2.status).toBe('error');
      expect(effects).toContainEqual({ type: 'SCHEDULE_RESET', delayMs: 2000 });
      expect(getAddToCartView(s2)).toMatchObject({ label: 'try again', disabled: false, ariaBusy: false });

      const s3 = transitionAddToCart(s2, { type: 'TIMER_EXPIRED' }).state;
      expect(s3.status).toBe('idle');
    });

    it('treats illegal transitions as no-ops', () => {
      const s0 = createAddToCartState();
      expect(transitionAddToCart(s0, { type: 'SUCCESS' }).state).toEqual(s0);
      expect(transitionAddToCart(s0, { type: 'TIMER_EXPIRED' }).state).toEqual(s0);
    });
  });

  describe('2.2 playerButtonFSM', () => {
    it('toggles paused -> playing (sync) and loading (async)', () => {
      const s0 = createPlayerState({ trackIndex: 1, trackCount: 8 });
      const syncPlay = transitionPlayer(s0, { type: 'CLICK' });
      expect(syncPlay.state.status).toBe('playing');
      expect(getPlayerButtonView(syncPlay.state)).toMatchObject({
        icon: '⏸',
        ariaPressed: 'true',
        ariaBusy: 'false',
        ariaLabel: 'Pause audio',
      });

      const asyncPlay = transitionPlayer(s0, { type: 'CLICK', asyncLoad: true });
      expect(asyncPlay.state.status).toBe('loading');
      expect(getPlayerButtonView(asyncPlay.state).ariaBusy).toBe('true');

      const ready = transitionPlayer(asyncPlay.state, { type: 'AUDIO_READY' });
      expect(ready.state.status).toBe('playing');

      const err = transitionPlayer(asyncPlay.state, { type: 'AUDIO_ERROR' });
      expect(err.state.status).toBe('error');
      expect(getPlayerButtonView(err.state)).toMatchObject({
        ariaPressed: 'false',
        ariaBusy: 'false',
        label: 'unavailable',
      });

      const retry = transitionPlayer(err.state, { type: 'CLICK' });
      expect(retry.state.status).toBe('loading');
    });

    it('handles playing -> paused, TRACK_END wrap-around, SELECT_TRACK, NEXT/PREV', () => {
      let s = createPlayerState({ status: 'playing', trackIndex: 7, trackCount: 8, progressPct: 80 });
      const ended = transitionPlayer(s, { type: 'TRACK_END' }).state;
      expect(ended.status).toBe('playing');
      expect(ended.trackIndex).toBe(0);
      expect(ended.progressPct).toBe(0);

      const prevWrap = transitionPlayer(ended, { type: 'PREV_TRACK' }).state;
      expect(prevWrap.trackIndex).toBe(7);
      expect(prevWrap.progressPct).toBe(0);

      const nextWrap = transitionPlayer(prevWrap, { type: 'NEXT_TRACK' }).state;
      expect(nextWrap.trackIndex).toBe(0);

      const selected = transitionPlayer(s, { type: 'SELECT_TRACK', trackIndex: 2 }).state;
      expect(selected.status).toBe('playing');
      expect(selected.trackIndex).toBe(2);
      expect(selected.progressPct).toBe(0);

      const paused = transitionPlayer(selected, { type: 'CLICK' }).state;
      expect(paused.status).toBe('paused');
      expect(getPlayerButtonView(paused)).toMatchObject({
        icon: '▶',
        ariaPressed: 'false',
        ariaLabel: 'Play audio',
      });
    });

    it('normalizes out-of-bounds/NaN track indices cleanly', () => {
      const s0 = createPlayerState({ trackIndex: 0, trackCount: 8 });
      expect(transitionPlayer(s0, { type: 'SELECT_TRACK', trackIndex: -1 }).state.trackIndex).toBe(7);
      expect(transitionPlayer(s0, { type: 'SELECT_TRACK', trackIndex: 8 }).state.trackIndex).toBe(0);
      expect(transitionPlayer(s0, { type: 'SELECT_TRACK', trackIndex: Number.NaN }).state.trackIndex).toBe(0);
    });
  });

  describe('2.3 promoApplyFSM', () => {
    it('rejects empty/whitespace promo with inline error and no request effect', () => {
      const { state: s1, effects } = transitionPromoApply(createPromoApplyState(), { type: 'CLICK', code: '   ' });
      expect(s1.status).toBe('invalid');
      expect(s1.error).toBe('enter a code');
      expect(effects).toEqual([]);
    });

    it('transitions idle -> validating -> applied -> idle (REMOVE) and guards double-submit', () => {
      const { state: s1, effects } = transitionPromoApply(createPromoApplyState(), { type: 'CLICK', code: ' y2kbabe10 ' });
      expect(s1.status).toBe('validating');
      expect(effects).toContainEqual({ type: 'VALIDATE_PROMO', code: 'Y2KBABE10' });
      expect(getPromoApplyView(s1)).toMatchObject({ label: 'checking...', disabled: true, inputReadOnly: false });

      // Double-submit guard
      const dup = transitionPromoApply(s1, { type: 'CLICK', code: 'Y2KBABE10' });
      expect(dup.state.status).toBe('validating');
      expect(dup.effects).toEqual([]);

      const applied = transitionPromoApply(s1, { type: 'VALID', code: 'Y2KBABE10', discountRate: 0.1 }).state;
      expect(applied.status).toBe('applied');
      expect(getPromoApplyView(applied)).toMatchObject({
        label: 'applied!',
        disabled: true,
        inputReadOnly: true,
        showRemove: true,
      });

      const reset = transitionPromoApply(applied, { type: 'REMOVE' }).state;
      expect(reset.status).toBe('idle');
      expect(reset.appliedCode).toBeNull();
      expect(getPromoApplyView(reset)).toMatchObject({ label: 'apply', disabled: false, inputReadOnly: false, showRemove: false });
    });

    it('transitions validating -> invalid keeping input and exposing ariaDescribedBy', () => {
      const s1 = transitionPromoApply(createPromoApplyState(), { type: 'ENTER', code: 'BADCODE' }).state;
      const s2 = transitionPromoApply(s1, { type: 'INVALID' }).state;
      expect(s2.status).toBe('invalid');
      expect(s2.inputValue).toBe('BADCODE');
      expect(s2.error).toBe('invalid or expired code');
      expect(getPromoApplyView(s2).ariaDescribedBy).toBe('promo-error');
    });
  });

  describe('2.4 newsletterFSM', () => {
    it('rejects invalid email and retains erroneous value', () => {
      const { state: s1, effects } = transitionNewsletter(createNewsletterState(), { type: 'SUBMIT', email: 'not-an-email' });
      expect(s1.status).toBe('error');
      expect(s1.error).toBe('please enter a valid email');
      expect(s1.email).toBe('not-an-email');
      expect(effects).toEqual([]);
    });

    it('transitions idle -> submitting -> subscribed -> idle on INPUT_CHANGE and guards double-submit', () => {
      const { state: s1, effects } = transitionNewsletter(createNewsletterState(), { type: 'SUBMIT', email: ' Babe@Dollhouse.Y2K ' });
      expect(s1.status).toBe('submitting');
      expect(effects).toContainEqual({ type: 'SUBSCRIBE_EMAIL', email: 'babe@dollhouse.y2k' });
      expect(getNewsletterView(s1)).toMatchObject({ label: '...', disabled: true, ariaBusy: 'true' });

      // Double-submit guard
      expect(transitionNewsletter(s1, { type: 'SUBMIT', email: 'babe@dollhouse.y2k' }).effects).toEqual([]);

      const s2 = transitionNewsletter(s1, { type: 'SUCCESS' }).state;
      expect(s2.status).toBe('subscribed');
      expect(s2.email).toBe('');
      expect(s2.message).toBe('welcome 2 the club!');
      expect(getNewsletterView(s2)).toMatchObject({ label: 'joined!', disabled: true, ariaBusy: 'false' });

      const s3 = transitionNewsletter(s2, { type: 'INPUT_CHANGE', email: 'new@b.co' }).state;
      expect(s3.status).toBe('idle');
      expect(getNewsletterView(s3).disabled).toBe(false);
    });

    it('transitions submitting -> error on FAIL', () => {
      const s1 = transitionNewsletter(createNewsletterState(), { type: 'SUBMIT', email: 'a@b.co' }).state;
      const s2 = transitionNewsletter(s1, { type: 'FAIL', error: 'already subscribed' }).state;
      expect(s2.status).toBe('error');
      expect(s2.error).toBe('already subscribed');
      expect(getNewsletterView(s2)).toMatchObject({ label: 'go!', disabled: false });
    });
  });

  describe('2.5 startMenuFSM', () => {
    it('opens on CLICK and closes on CLICK, CLICK_OUTSIDE, SELECT_ITEM, ESCAPE (with FOCUS_TRIGGER)', () => {
      const s0 = createStartMenuState();
      expect(getStartMenuView(s0)).toMatchObject({ hidden: true, ariaExpanded: 'false', ariaHasPopup: 'menu' });

      const s1 = transitionStartMenu(s0, { type: 'CLICK' }).state;
      expect(s1.status).toBe('open');
      expect(getStartMenuView(s1)).toMatchObject({ hidden: false, ariaExpanded: 'true' });

      expect(transitionStartMenu(s1, { type: 'CLICK' }).state.status).toBe('closed');
      expect(transitionStartMenu(s1, { type: 'CLICK_OUTSIDE' }).state.status).toBe('closed');
      expect(transitionStartMenu(s1, { type: 'SELECT_ITEM' }).state.status).toBe('closed');

      const esc = transitionStartMenu(s1, { type: 'ESCAPE' });
      expect(esc.state.status).toBe('closed');
      expect(esc.effects).toContainEqual({ type: 'FOCUS_TRIGGER' });
    });
  });

  describe('2.6 windowFSM', () => {
    it('handles open -> minimized -> open, close -> closed -> reopen, and RESTORE_ALL', () => {
      expect(VALID_WINDOW_IDS.has('new-message')).toBe(true);
      expect(resolveWindowId('win-msg')).toBe('new-message');

      let mgr = createWindowManagerState();
      expect(getWindowView(mgr, 'new-message')).toMatchObject({ status: 'open', ariaHidden: 'false', taskbarAriaPressed: 'true' });

      mgr = transitionWindow(mgr, { type: 'CLICK_MINIMIZE', windowId: 'new-message' }).state;
      expect(getWindowView(mgr, 'new-message')).toMatchObject({ status: 'minimized', ariaHidden: 'true', taskbarAriaPressed: 'false' });

      mgr = transitionWindow(mgr, { type: 'CLICK_TASKBAR', windowId: 'new-message' }).state;
      expect(mgr.windows['new-message']).toBe('open');

      mgr = transitionWindow(mgr, { type: 'CLICK_CLOSE', windowId: 'new-message' }).state;
      expect(getWindowView(mgr, 'new-message')).toMatchObject({ status: 'closed', ariaHidden: 'true' });

      mgr = transitionWindow(mgr, { type: 'REOPEN_FROM_MENU', windowId: 'new-message' }).state;
      expect(mgr.windows['new-message']).toBe('open');

      mgr = transitionWindow(mgr, { type: 'CLICK_CLOSE', windowId: 'win-blog' }).state;
      mgr = transitionWindow(mgr, { type: 'CLICK_MINIMIZE', windowId: 'win-faves' }).state;
      mgr = transitionWindow(mgr, { type: 'RESTORE_ALL' }).state;
      expect(mgr.windows.blog).toBe('open');
      expect(mgr.windows.faves).toBe('open');
    });

    it('treats unregistered windowId as a benign no-op without throwing', () => {
      const mgr = createWindowManagerState();
      expect(() => transitionWindow(mgr, { type: 'CLICK_CLOSE', windowId: 'nonexistent-win' })).not.toThrow();
      expect(transitionWindow(mgr, { type: 'CLICK_CLOSE', windowId: 'nonexistent-win' }).state).toEqual(mgr);
    });
  });
});
