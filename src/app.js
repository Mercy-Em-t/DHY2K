import { createApiClient, formatApiError } from '../apiClient.js';
import { PLAYLIST_TRACKS as FALLBACK_PLAYLIST } from './data/playlist.js';
import { SEED_BLOG_POSTS } from './data/blog.js';
import { LEGAL_DOCS, COOKIE_CATEGORIES } from './data/legalCopy.js';
import {
  CURRENCY_CONFIG,
  DEFAULT_CURRENCY,
  formatMoney,
} from './utils/currency.js';
import {
  getShippingZonesForCurrency,
  resolveShippingZone,
  calculateShippingCents,
} from './utils/shipping.js';
import { sanitizeSearchQuery } from './utils/sanitize.js';
import { createClockController } from './state/clock.js';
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
  createWindowManagerState,
  transitionWindow,
  getWindowView,
  createAuthFsmState,
  transitionAuthFsm,
  createCheckoutFsmState,
  transitionCheckoutFsm,
  getCheckoutFsmView,
} from './fsm/index.js';

const WINDOW_DOM_MAP = Object.freeze({
  'quick-links': { elId: 'win-quicklinks', label: 'quick links' },
  cute: { elId: 'win-cute', label: 'cute.jpg' },
  'new-message': { elId: 'win-msg', label: 'new message!' },
  'new-arrivals': { elId: 'new-arrivals', label: 'new arrivals' },
  blog: { elId: 'win-blog', label: 'blog corner' },
  faves: { elId: 'win-faves', label: 'my faves' },
  welcome: { elId: 'welcome-banner', label: 'welcome' },
});

const FREE_GIFT_LABELS = Object.freeze({
  KES: 'KSh 3,750',
  USD: '$75',
});

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = text;
  return node;
}

function clearChildren(node) {
  while (node && node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

export function initDollhouseApp(doc = document) {
  const win = typeof window !== 'undefined' ? window : null;
  const runtimeConfig = {
    apiBaseUrl: '/api/v1',
    useMockApi: true,
    timeoutMs: 8000,
    ...(win && win.DOLLHOUSE_CONFIG ? win.DOLLHOUSE_CONFIG : {}),
  };
  if (win) {
    win.DOLLHOUSE_CONFIG = runtimeConfig;
  }

  const apiClient = createApiClient(runtimeConfig);
  if (win) {
    win.__dollhouseApi = apiClient;
  }

  // Application State (hydrated via apiClient)
  let currentCurrency = DEFAULT_CURRENCY;
  let catalogItems = [];
  let cartSnapshot = {
    cartId: 'c_local_mock',
    currency: currentCurrency,
    itemCount: 0,
    items: [],
    promo: null,
    subtotalCents: 0,
    discountCents: 0,
    shippingCents: 0,
    taxCents: 0,
    totalCents: 0,
    freeShippingEligible: false,
    freeShippingThresholdCents: CURRENCY_CONFIG[currentCurrency].freeShippingThresholdCents,
    freeShippingRemainingCents: CURRENCY_CONFIG[currentCurrency].freeShippingThresholdCents,
    formattedSubtotal: formatMoney(0, currentCurrency),
    formattedDiscount: formatMoney(0, currentCurrency),
    formattedTotal: formatMoney(0, currentCurrency),
  };
  let playlistTracks = [...FALLBACK_PLAYLIST];
  let playerState = createPlayerState({
    status: 'paused',
    trackIndex: 1, // 02 vida digital default
    trackCount: playlistTracks.length,
    progressPct: 33,
  });
  let promoFsm = createPromoApplyState();
  let newsletterFsm = createNewsletterState();
  let startMenuFsm = createStartMenuState();
  let windowMgr = createWindowManagerState();
  const addBtnStates = new Map();
  const addBtnTimers = new Map();

  let currentSearchQuery = '';
  let activeCategory = '';
  let showAllProducts = false;
  let toastTimer = null;
  let searchDebounceTimer = null;
  let progressInterval = null;
  let cartOpen = false;
  let lastCartTrigger = null;
  let infoOpen = false;
  let activeInfoDoc = 'faq';
  let lastInfoTrigger = null;
  let authOpen = false;
  let lastAuthTrigger = null;
  let currentUser = null;
  let authFsm = createAuthFsmState();
  let checkoutOpen = false;
  let lastCheckoutTrigger = null;
  let checkoutFsm = createCheckoutFsmState();
  const cartBusyProductIds = new Set();
  let blogPosts = SEED_BLOG_POSTS.map((p) => ({ ...p }));
  let blogOpen = false;
  let activeBlogSlug = blogPosts[0]?.slug || '';
  let blogAdminMode = false;
  let lastBlogTrigger = null;
  const COOKIE_STORAGE_KEY = 'dh_cookie_consent';

  function loadCookieConsent() {
    const defaults = { necessary: true, preferences: false, analytics: false, marketing: false };
    try {
      if (win && win.localStorage) {
        const raw = win.localStorage.getItem(COOKIE_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          return {
            necessary: true,
            preferences: Boolean(parsed.preferences),
            analytics: Boolean(parsed.analytics),
            marketing: Boolean(parsed.marketing),
          };
        }
      }
    } catch {
      // Fallback to defaults if storage is unavailable
    }
    return defaults;
  }

  function saveCookieConsent(consent) {
    try {
      if (win && win.localStorage) {
        win.localStorage.setItem(
          COOKIE_STORAGE_KEY,
          JSON.stringify({ ...consent, necessary: true, updatedAt: new Date().toISOString() })
        );
      }
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  function trackEvent(eventType, payload = {}) {
    if (!loadCookieConsent().analytics) return;
    if (typeof apiClient.trackAnalyticsEvent === 'function') {
      apiClient.trackAnalyticsEvent({ eventType, payload }).catch(() => {});
    }
  }

  function renderInfoModal(docKey) {
    const docEntry = LEGAL_DOCS[docKey] || LEGAL_DOCS.faq;
    activeInfoDoc = docEntry.id;
    const titleEl = byId('info-modal-title');
    const tabsEl = byId('info-modal-tabs');
    const bodyEl = byId('info-modal-body');
    if (titleEl) titleEl.textContent = docEntry.windowTitle;

    if (tabsEl) {
      clearChildren(tabsEl);
      Object.values(LEGAL_DOCS).forEach((entry) => {
        const isCurrent = entry.id === docEntry.id;
        const tabBtn = el(
          'button',
          `px-2.5 py-1 rounded border-1.5 border-ink text-xs font-bold cursor-pointer ${
            isCurrent ? 'bg-hotpink text-white' : 'bg-white hover:bg-pink-100 text-ink'
          }`,
          entry.tabLabel
        );
        tabBtn.type = 'button';
        tabBtn.setAttribute('role', 'tab');
        tabBtn.setAttribute('aria-selected', isCurrent ? 'true' : 'false');
        tabBtn.addEventListener('click', () => renderInfoModal(entry.id));
        tabsEl.appendChild(tabBtn);
      });
    }

    if (bodyEl) {
      clearChildren(bodyEl);
      const header = el('div', 'space-y-1 border-b border-ink/20 pb-2');
      header.appendChild(el('h2', 'font-display font-bold text-lg text-ink', docEntry.title));
      header.appendChild(el('p', 'text-[11px] font-mono text-ink/70', `Last updated: ${docEntry.updatedAt}`));
      if (docEntry.intro) {
        header.appendChild(el('p', 'text-xs text-ink/90', docEntry.intro));
      }
      bodyEl.appendChild(header);

      docEntry.sections.forEach((sec) => {
        const secWrap = el('section', 'space-y-1.5');
        secWrap.appendChild(el('h3', 'font-bold text-xs sm:text-sm text-ink', sec.heading));
        const ul = el('ul', 'list-disc pl-5 space-y-1 text-xs text-ink/85');
        sec.items.forEach((text) => {
          ul.appendChild(el('li', '', text));
        });
        secWrap.appendChild(ul);
        bodyEl.appendChild(secWrap);
      });

      if (docEntry.id === 'cookies') {
        const consent = loadCookieConsent();
        const form = el('form', 'space-y-2.5 pt-2 border-t border-ink/20');
        form.id = 'cookie-prefs-form';

        COOKIE_CATEGORIES.forEach((cat) => {
          const row = el('label', 'flex items-start gap-2.5 p-2 rounded border border-ink/20 bg-pink-50/50 cursor-pointer');
          const checkbox = document.createElement('input');
          checkbox.type = 'checkbox';
          checkbox.id = `cookie-cat-${cat.id}`;
          checkbox.name = cat.id;
          checkbox.checked = cat.required ? true : Boolean(consent[cat.id]);
          checkbox.disabled = cat.required;
          checkbox.className = 'mt-0.5 accent-pink-500';
          row.appendChild(checkbox);

          const textWrap = el('div', 'space-y-0.5 text-xs');
          textWrap.appendChild(
            el('div', 'font-bold text-ink', cat.required ? `${cat.label} (Always Active)` : cat.label)
          );
          textWrap.appendChild(el('div', 'text-ink/80', cat.purpose));
          textWrap.appendChild(el('div', 'text-[10px] font-mono text-ink/60', `Examples: ${cat.examples}`));
          row.appendChild(textWrap);
          form.appendChild(row);
        });

        const saveBtn = el('button', 'retro-btn bg-babyblue hover:bg-cyany2k px-4 py-1.5 rounded text-xs font-bold', 'Save Preferences');
        saveBtn.type = 'submit';
        saveBtn.id = 'cookie-prefs-save';
        form.appendChild(saveBtn);

        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const next = {
            necessary: true,
            preferences: Boolean(byId('cookie-cat-preferences')?.checked),
            analytics: Boolean(byId('cookie-cat-analytics')?.checked),
            marketing: Boolean(byId('cookie-cat-marketing')?.checked),
          };
          saveCookieConsent(next);
          announceSr('Cookie preferences saved.');
          showToast('Cookie preferences saved! ♡');
        });

        bodyEl.appendChild(form);
      }
    }
  }

  function isBlogAdmin() {
    return Boolean(currentUser && currentUser.role === 'admin');
  }

  function updateBlogAdminVisibility() {
    const newBtn = byId('blog-admin-new-btn');
    if (newBtn) {
      newBtn.classList.toggle('hidden', !isBlogAdmin());
    }
    if (!isBlogAdmin() && blogAdminMode) {
      blogAdminMode = false;
      byId('blog-admin-form')?.classList.add('hidden');
      byId('blog-modal-body')?.classList.remove('hidden');
    }
  }

  function renderBlogList() {
    const listEl = byId('blog-list');
    if (!listEl) return;
    clearChildren(listEl);
    if (!blogPosts.length) {
      listEl.appendChild(el('p', 'text-[11px] font-mono text-ink/60', 'no posts yet — check back soon!'));
      return;
    }
    blogPosts.forEach((post) => {
      const btn = el(
        'button',
        'block w-full text-left hover:text-pinkink underline decoration-dotted cursor-pointer',
        `› ${post.title}`
      );
      btn.type = 'button';
      btn.setAttribute('data-blog-slug', post.slug);
      btn.addEventListener('click', (e) => openBlogModal(post.slug, e.currentTarget));
      listEl.appendChild(btn);
    });
  }

  async function refreshBlogPosts() {
    if (typeof apiClient.getBlogPosts !== 'function') {
      renderBlogList();
      return;
    }
    const res = await apiClient.getBlogPosts({ currency: currentCurrency }).catch(() => ({ ok: false }));
    if (res.ok && res.data && Array.isArray(res.data.items)) {
      blogPosts = res.data.items;
    } else if (!res.ok) {
      blogPosts = SEED_BLOG_POSTS.map((p) => ({ ...p }));
      showToast('Using offline blog backup ✎');
    }
    renderBlogList();
  }

  function renderBlogModalContent(post) {
    const tabsEl = byId('blog-modal-tabs');
    const bodyEl = byId('blog-modal-body');
    const formEl = byId('blog-admin-form');
    const titleEl = byId('blog-modal-title');
    updateBlogAdminVisibility();

    if (tabsEl) {
      clearChildren(tabsEl);
      blogPosts.forEach((item) => {
        const isActive = !blogAdminMode && post && item.slug === post.slug;
        const tabBtn = el(
          'button',
          `retro-btn px-2 py-1 rounded text-[11px] font-bold max-w-[160px] truncate ${isActive ? 'bg-bubblegum text-ink' : 'bg-white text-ink hover:bg-pink-100'}`,
          item.title
        );
        tabBtn.type = 'button';
        tabBtn.setAttribute('role', 'tab');
        tabBtn.setAttribute('aria-selected', isActive ? 'true' : 'false');
        tabBtn.addEventListener('click', () => {
          blogAdminMode = false;
          openBlogModal(item.slug, lastBlogTrigger);
        });
        tabsEl.appendChild(tabBtn);
      });
    }

    if (blogAdminMode) {
      if (titleEl) titleEl.textContent = 'blog_publisher.exe';
      if (bodyEl) bodyEl.classList.add('hidden');
      if (formEl) formEl.classList.remove('hidden');
      return;
    }

    if (formEl) formEl.classList.add('hidden');
    if (bodyEl) {
      bodyEl.classList.remove('hidden');
      clearChildren(bodyEl);
      if (!post) {
        bodyEl.appendChild(el('p', 'font-mono text-ink/70', 'Pick an article tab above to start reading!'));
        return;
      }
      if (titleEl) titleEl.textContent = `${post.slug}.txt`;
      const metaParts = [post.category || 'style', post.authorName || 'dollhouse editorial'];
      if (post.publishedAt) metaParts.push(String(post.publishedAt).slice(0, 10));
      const header = el('div', 'space-y-1 border-b-2 border-ink/15 pb-3');
      header.appendChild(el('p', 'text-[10px] font-mono uppercase tracking-wider text-pinkink font-bold', metaParts.join(' • ')));
      header.appendChild(el('h3', 'font-display font-bold text-xl text-ink leading-tight', post.title));
      header.appendChild(el('p', 'text-xs text-ink/80 italic', post.excerpt));
      bodyEl.appendChild(header);

      const paragraphs = Array.isArray(post.paragraphs) && post.paragraphs.length
        ? post.paragraphs
        : String(post.body || '').split(/\n\n+/).map((s) => s.trim()).filter(Boolean);
      const prose = el('div', 'space-y-3 leading-relaxed text-ink');
      paragraphs.forEach((pText) => prose.appendChild(el('p', '', pText)));
      bodyEl.appendChild(prose);

      const featured = Array.isArray(post.featuredProducts) ? post.featuredProducts : [];
      if (featured.length) {
        const shopWrap = el('div', 'border-t-2 border-ink/15 pt-3 space-y-2');
        shopWrap.appendChild(el('p', 'font-display font-bold text-sm text-ink', 'Shop featured pieces'));
        const grid = el('div', 'grid grid-cols-1 sm:grid-cols-3 gap-2.5');
        featured.forEach((prod) => {
          const card = el('div', 'border-2 border-ink rounded p-2 bg-pink-50/40 flex flex-col justify-between gap-2');
          const top = el('div', 'space-y-0.5');
          top.appendChild(el('p', 'font-bold text-xs text-ink leading-tight', prod.shortName || prod.title || prod.name));
          top.appendChild(el('p', 'font-mono text-xs text-ink/80', formatMoney(prod.priceCents, prod.currency || currentCurrency)));
          const addBtn = el('button', 'retro-btn w-full bg-bubblegum hover:bg-hotpink py-1 rounded text-[11px] font-bold', '+ add to cart');
          addBtn.type = 'button';
          addBtn.setAttribute('data-blog-add-product', prod.id);
          addBtn.addEventListener('click', () => handleAddToCart(prod));
          card.appendChild(top);
          card.appendChild(addBtn);
          grid.appendChild(card);
        });
        shopWrap.appendChild(grid);
        bodyEl.appendChild(shopWrap);
      }
    }
  }

  async function openBlogModal(slug = '', triggerEl = null) {
    const modal = byId('blog-modal');
    if (!modal) return;
    if (triggerEl) lastBlogTrigger = triggerEl;
    else if (!blogOpen) lastBlogTrigger = doc.activeElement;

    const targetSlug = slug || activeBlogSlug || blogPosts[0]?.slug || '';
    activeBlogSlug = targetSlug;
    let activePost = blogPosts.find((p) => p.slug === targetSlug) || blogPosts[0] || null;

    if (targetSlug && typeof apiClient.getBlogPost === 'function') {
      const res = await apiClient.getBlogPost(targetSlug, { currency: currentCurrency }).catch(() => ({ ok: false }));
      if (res.ok && res.data) {
        activePost = res.data;
        activeBlogSlug = res.data.slug;
      }
    }

    renderBlogModalContent(activePost);
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    blogOpen = true;
    const closeBtn = byId('blog-modal-close');
    if (closeBtn) closeBtn.focus();
  }

  function closeBlogModal() {
    const modal = byId('blog-modal');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    blogOpen = false;
    blogAdminMode = false;
    byId('blog-admin-form')?.classList.add('hidden');
    byId('blog-admin-error')?.classList.add('hidden');
    byId('blog-modal-body')?.classList.remove('hidden');
    if (lastBlogTrigger && typeof lastBlogTrigger.focus === 'function') {
      lastBlogTrigger.focus();
    }
    lastBlogTrigger = null;
  }

  function openInfoModal(docKey = 'faq', triggerEl = null) {
    const modal = byId('info-modal');
    if (!modal) return;
    lastInfoTrigger = triggerEl || doc.activeElement;
    renderInfoModal(docKey);
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    infoOpen = true;
    const closeBtn = byId('info-modal-close');
    if (closeBtn) closeBtn.focus();
  }

  function closeInfoModal() {
    const modal = byId('info-modal');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    infoOpen = false;
    if (lastInfoTrigger && typeof lastInfoTrigger.focus === 'function') {
      lastInfoTrigger.focus();
    }
    lastInfoTrigger = null;
  }

  const AUTH_FIELD_MAP = Object.freeze({
    loginEmail: { inputId: 'auth-login-email', errId: 'auth-login-email-err' },
    loginPassword: { inputId: 'auth-login-password', errId: 'auth-login-password-err' },
    regName: { inputId: 'auth-reg-name', errId: 'auth-reg-name-err' },
    regEmail: { inputId: 'auth-reg-email', errId: 'auth-reg-email-err' },
    regPassword: { inputId: 'auth-reg-password', errId: 'auth-reg-password-err' },
  });

  function clearAuthPasswords() {
    const loginPw = byId('auth-login-password');
    const regPw = byId('auth-reg-password');
    if (loginPw) {
      loginPw.value = '';
      loginPw.type = 'password';
    }
    if (regPw) {
      regPw.value = '';
      regPw.type = 'password';
    }
  }

  function applyAuthEffects(effects) {
    effects.forEach((ef) => {
      if (ef.type === 'CLEAR_PASSWORDS') {
        clearAuthPasswords();
      } else if (ef.type === 'FOCUS_FIELD' && AUTH_FIELD_MAP[ef.field]) {
        const node = byId(AUTH_FIELD_MAP[ef.field].inputId);
        if (node) node.focus();
      }
    });
  }

  function updateAuthUI() {
    const signInBtn = byId('sign-in-btn');
    const loginForm = byId('auth-login-form');
    const regForm = byId('auth-register-form');
    const tabs = byId('auth-tabs');
    const loginTab = byId('auth-tab-login');
    const regTab = byId('auth-tab-register');
    const profileView = byId('auth-profile-view');
    const errBox = byId('auth-error');
    const loginSubmit = byId('auth-login-submit');
    const regSubmit = byId('auth-reg-submit');
    const confirmBox = byId('dpa-delete-confirm-box');
    const confirmBtn = byId('dpa-delete-confirm-btn');
    const deleteBtn = byId('dpa-delete-btn');
    const loginPwInput = byId('auth-login-password');
    const regPwInput = byId('auth-reg-password');
    const toggleLoginBtn = byId('toggle-login-pw');
    const toggleRegBtn = byId('toggle-reg-pw');

    const busy = authFsm.status === 'submitting';
    if (loginSubmit) {
      loginSubmit.disabled = busy;
      loginSubmit.setAttribute('aria-busy', busy ? 'true' : 'false');
      loginSubmit.textContent = busy ? 'Signing in...' : 'Sign In →';
    }
    if (regSubmit) {
      regSubmit.disabled = busy;
      regSubmit.setAttribute('aria-busy', busy ? 'true' : 'false');
      regSubmit.textContent = busy ? 'Creating...' : 'Create Account →';
    }
    if (confirmBtn) {
      confirmBtn.disabled = busy;
      confirmBtn.textContent = busy ? 'Deactivating...' : 'Confirm Deactivate';
    }

    if (loginPwInput) loginPwInput.type = authFsm.showLoginPw ? 'text' : 'password';
    if (toggleLoginBtn) {
      toggleLoginBtn.textContent = authFsm.showLoginPw ? 'Hide' : 'Show';
      toggleLoginBtn.setAttribute('aria-pressed', authFsm.showLoginPw ? 'true' : 'false');
      toggleLoginBtn.setAttribute('aria-label', authFsm.showLoginPw ? 'Hide password' : 'Show password');
    }
    if (regPwInput) regPwInput.type = authFsm.showRegPw ? 'text' : 'password';
    if (toggleRegBtn) {
      toggleRegBtn.textContent = authFsm.showRegPw ? 'Hide' : 'Show';
      toggleRegBtn.setAttribute('aria-pressed', authFsm.showRegPw ? 'true' : 'false');
      toggleRegBtn.setAttribute('aria-label', authFsm.showRegPw ? 'Hide password' : 'Show password');
    }

    // Per-field error rendering & aria-invalid
    Object.entries(AUTH_FIELD_MAP).forEach(([key, ids]) => {
      const msg = authFsm.fieldErrors[key] || '';
      const inputEl = byId(ids.inputId);
      const errEl = byId(ids.errId);
      if (inputEl) {
        if (msg) inputEl.setAttribute('aria-invalid', 'true');
        else inputEl.removeAttribute('aria-invalid');
      }
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.toggle('hidden', !msg);
      }
    });

    if (errBox) {
      errBox.textContent = authFsm.formError || '';
      errBox.classList.toggle('hidden', !authFsm.formError);
    }

    if (currentUser) {
      if (signInBtn) signInBtn.textContent = `account (${(currentUser.fullName || currentUser.email || 'user').split(' ')[0]})`;
      if (tabs) tabs.classList.add('hidden');
      if (loginForm) loginForm.classList.add('hidden');
      if (regForm) regForm.classList.add('hidden');
      if (profileView) profileView.classList.remove('hidden');
      if (confirmBox) confirmBox.classList.toggle('hidden', !authFsm.confirmDeleteOpen);
      if (deleteBtn) deleteBtn.classList.toggle('hidden', authFsm.confirmDeleteOpen);
      const nameEl = byId('auth-profile-name');
      const emailEl = byId('auth-profile-email');
      const roleEl = byId('auth-profile-role');
      if (nameEl) nameEl.textContent = currentUser.fullName || 'Dollhouse Member';
      if (emailEl) emailEl.textContent = currentUser.email || '';
      if (roleEl) roleEl.textContent = `role: ${currentUser.role || 'customer'}`;
    } else {
      const isLogin = authFsm.tab === 'login';
      if (signInBtn) signInBtn.textContent = 'sign in';
      if (tabs) tabs.classList.remove('hidden');
      if (profileView) profileView.classList.add('hidden');
      if (confirmBox) confirmBox.classList.add('hidden');
      if (deleteBtn) deleteBtn.classList.remove('hidden');
      if (loginTab) {
        loginTab.setAttribute('aria-selected', isLogin ? 'true' : 'false');
        loginTab.className = `flex-1 retro-btn ${isLogin ? 'bg-babyblue' : 'bg-white'} py-1 rounded font-bold`;
      }
      if (regTab) {
        regTab.setAttribute('aria-selected', !isLogin ? 'true' : 'false');
        regTab.className = `flex-1 retro-btn ${!isLogin ? 'bg-babyblue' : 'bg-white'} py-1 rounded font-bold`;
      }
      if (loginForm) loginForm.classList.toggle('hidden', !isLogin);
      if (regForm) regForm.classList.toggle('hidden', isLogin);
    }
  }

  function dispatchAuth(event) {
    const res = transitionAuthFsm(authFsm, event);
    authFsm = res.state;
    updateAuthUI();
    applyAuthEffects(res.effects);
    return res;
  }

  function setAuthTab(tab) {
    dispatchAuth({ type: 'SWITCH_TAB', tab });
  }

  function showAuthError(msg) {
    dispatchAuth({ type: 'AUTH_FAIL', error: msg });
  }

  function openAuthModal(triggerEl = null) {
    const modal = byId('auth-modal');
    if (!modal) return;
    lastAuthTrigger = triggerEl || doc.activeElement;
    if (currentUser && authFsm.status !== 'authenticated') {
      authFsm = transitionAuthFsm(authFsm, { type: 'AUTH_SUCCESS' }).state;
    }
    updateAuthUI();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    authOpen = true;
    const closeBtn = byId('auth-modal-close');
    if (closeBtn) closeBtn.focus();
  }

  function closeAuthModal() {
    const modal = byId('auth-modal');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    authOpen = false;
    dispatchAuth({ type: 'CLOSE_MODAL' });
    if (lastAuthTrigger && typeof lastAuthTrigger.focus === 'function') {
      lastAuthTrigger.focus();
    }
    lastAuthTrigger = null;
  }

  function renderCheckoutBreakdown(orderData) {
    const container = byId('checkout-breakdown');
    if (!container) return;
    clearChildren(container);
    if (!orderData) return;

    const currency = orderData.currency || currentCurrency;
    const subtotalText = orderData.formattedSubtotal || formatMoney(orderData.subtotalCents || 0, currency);
    const addRow = (label, value, extraClass = '') => {
      const row = el('div', `flex justify-between ${extraClass}`.trim());
      row.appendChild(el('span', '', label));
      row.appendChild(el('span', 'font-mono', value));
      container.appendChild(row);
    };

    addRow('Subtotal', subtotalText);
    if ((orderData.discountCents || 0) > 0) {
      const discText = orderData.formattedDiscount || formatMoney(orderData.discountCents, currency);
      addRow('Discount', discText.startsWith('-') ? discText : `-${discText}`, 'text-pinkink font-bold');
    }
    const shipCents = orderData.shippingCents || 0;
    const shipText = shipCents === 0 ? 'FREE ✨' : (orderData.formattedShipping || formatMoney(shipCents, currency));
    addRow('Shipping', shipText);
  }

  function updateCheckoutUI() {
    const view = getCheckoutFsmView(checkoutFsm);
    const checkoutBtn = byId('checkout-btn');
    if (checkoutBtn) {
      checkoutBtn.textContent = view.checkoutBtnLabel;
      checkoutBtn.disabled = view.isSubmittingOrder;
    }

    const orderData = checkoutFsm.order;
    const idEl = byId('checkout-order-id');
    const totalEl = byId('checkout-order-total');
    const metaEl = byId('checkout-order-meta');
    const payErrBox = byId('payment-error-box');
    const phoneErrEl = byId('mpesa-phone-err');
    const phoneInput = byId('mpesa-phone-input');
    const mpesaNote = byId('mpesa-currency-note');
    const mpesaBtn = byId('mpesa-submit-btn');
    const stripeBtn = byId('stripe-pay-btn');
    const statusBox = byId('payment-status-box');

    if (orderData) {
      const currency = orderData.currency || currentCurrency;
      if (idEl) idEl.textContent = orderData.orderId || '';
      renderCheckoutBreakdown(orderData);
      if (totalEl) {
        totalEl.textContent = orderData.formattedTotal || formatMoney(orderData.totalCents || 0, currency);
      }
      if (metaEl) {
        const vatLabel =
          currency === 'KES'
            ? `Incl. 16% VAT${Number.isInteger(orderData.vatIncludedCents) ? ` (${formatMoney(orderData.vatIncludedCents, 'KES')})` : ''}`
            : 'Export 0% VAT';
        metaEl.textContent = `Currency: ${currency} • ${vatLabel}`;
      }
    }

    if (mpesaNote) mpesaNote.classList.toggle('hidden', view.mpesaAllowed);
    if (phoneInput) {
      phoneInput.disabled = !view.mpesaAllowed || view.isSubmittingMpesa || view.isSubmittingStripe;
      phoneInput.classList.toggle('hidden', !view.mpesaAllowed);
    }
    if (mpesaBtn) {
      mpesaBtn.disabled = view.mpesaDisabled;
      mpesaBtn.textContent = view.mpesaBtnLabel;
    }
    if (stripeBtn) {
      stripeBtn.disabled = view.stripeDisabled;
      stripeBtn.textContent = view.stripeBtnLabel;
    }

    if (payErrBox) {
      if (checkoutFsm.paymentError) {
        payErrBox.textContent = checkoutFsm.paymentError;
        payErrBox.classList.remove('hidden');
      } else {
        payErrBox.textContent = '';
        payErrBox.classList.add('hidden');
      }
    }
    if (phoneErrEl) {
      if (checkoutFsm.phoneError) {
        phoneErrEl.textContent = checkoutFsm.phoneError;
        phoneErrEl.classList.remove('hidden');
      } else {
        phoneErrEl.textContent = '';
        phoneErrEl.classList.add('hidden');
      }
    }
    if (statusBox) {
      if (checkoutFsm.paymentStatus) {
        statusBox.textContent = checkoutFsm.paymentStatus;
        statusBox.classList.remove('hidden');
      } else {
        statusBox.textContent = '';
        statusBox.classList.add('hidden');
      }
    }
  }

  function applyCheckoutEffects(effects) {
    effects.forEach((ef) => {
      if (ef.type === 'TOAST') showToast(ef.message);
      if (ef.type === 'FOCUS_PHONE') byId('mpesa-phone-input')?.focus();
      if (ef.type === 'OPEN_MODAL') openCheckoutModal(byId('taskbar-cart-btn'));
    });
  }

  function dispatchCheckout(event) {
    const res = transitionCheckoutFsm(checkoutFsm, event);
    checkoutFsm = res.state;
    updateCheckoutUI();
    applyCheckoutEffects(res.effects);
    return res;
  }

  function openCheckoutModal(triggerEl = null) {
    const modal = byId('checkout-modal');
    if (!modal || !checkoutFsm.order) return;
    lastCheckoutTrigger = triggerEl || doc.activeElement;
    updateCheckoutUI();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    checkoutOpen = true;
    const closeBtn = byId('checkout-modal-close');
    if (closeBtn) closeBtn.focus();
  }

  function closeCheckoutModal() {
    const modal = byId('checkout-modal');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    checkoutOpen = false;
    const phoneInput = byId('mpesa-phone-input');
    if (phoneInput) phoneInput.value = '';
    dispatchCheckout({ type: 'CLOSE_MODAL' });
    if (lastCheckoutTrigger && typeof lastCheckoutTrigger.focus === 'function') {
      lastCheckoutTrigger.focus();
    }
    lastCheckoutTrigger = null;
  }

  function syncShippingZoneOptions() {
    const zoneSel = byId('cart-shipping-zone');
    const estEl = byId('cart-shipping-estimate');
    const zones = getShippingZonesForCurrency(currentCurrency);
    let selectedZoneId = zones[0]?.id;

    if (zoneSel) {
      const prev = zoneSel.value;
      const matchesCurrent = zones.some((z) => z.id === prev);
      selectedZoneId = matchesCurrent ? prev : zones[0]?.id;

      const currentVals = Array.from(zoneSel.options).map((o) => o.value);
      const expectedVals = zones.map((z) => z.id);
      const sameOptions =
        currentVals.length === expectedVals.length &&
        currentVals.every((v, idx) => v === expectedVals[idx]);

      if (!sameOptions) {
        clearChildren(zoneSel);
        zones.forEach((z) => {
          const opt = doc.createElement('option');
          opt.value = z.id;
          opt.textContent = z.label;
          zoneSel.appendChild(opt);
        });
      }
      zoneSel.value = selectedZoneId;
    }

    if (estEl) {
      if (!cartSnapshot.itemCount) {
        estEl.textContent = '';
      } else {
        const resolved = resolveShippingZone(selectedZoneId, currentCurrency);
        const shipCents = calculateShippingCents({
          subtotalCents: cartSnapshot.subtotalCents || 0,
          discountCents: cartSnapshot.discountCents || 0,
          currency: currentCurrency,
          zoneId: resolved.id,
        });
        estEl.textContent =
          shipCents === 0
            ? 'Est. shipping: FREE ✨'
            : `Est. shipping: ${formatMoney(shipCents, currentCurrency)}`;
      }
    }
  }

  const byId = (id) => doc.getElementById(id);

  function announceSr(message) {
    const region = byId('sr-live-region');
    if (region) region.textContent = message;
  }

  function showToast(msg) {
    const toast = byId('toast');
    const msgEl = byId('toast-msg');
    if (!toast || !msgEl) return;
    msgEl.textContent = msg;
    toast.classList.remove('hidden');
    announceSr(msg);
    if (toastTimer !== null) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.add('hidden');
      toastTimer = null;
    }, 2800);
  }

  function updateCurrencyBanners() {
    const cfg = CURRENCY_CONFIG[currentCurrency];
    const toggleBtn = byId('currency-toggle');
    if (toggleBtn) {
      toggleBtn.textContent = currentCurrency;
      toggleBtn.setAttribute('aria-label', `Switch currency (current: ${currentCurrency})`);
    }
    doc.querySelectorAll('[data-shipping-banner]').forEach((node) => {
      node.textContent = `✦ FREE SHIPPING ON ORDERS OVER ${cfg.freeShippingLabel}`;
    });
    doc.querySelectorAll('[data-gift-banner]').forEach((node) => {
      node.textContent = `★ FREE GIFTS OVER ${FREE_GIFT_LABELS[currentCurrency]}`;
    });
  }

  async function refreshProducts() {
    const res = await apiClient.getProducts({
      q: currentSearchQuery || undefined,
      category: activeCategory || undefined,
      currency: currentCurrency,
    });
    if (res.ok && res.data && Array.isArray(res.data.items)) {
      catalogItems = res.data.items;
      renderProducts();
    } else if (!res.ok) {
      showToast(formatApiError(res.error));
    }
  }

  async function refreshCart() {
    const res = await apiClient.getCart({ currency: currentCurrency });
    if (res.ok && res.data) {
      cartSnapshot = res.data;
      updateCartUI();
    } else if (!res.ok) {
      showToast(formatApiError(res.error));
    }
  }

  async function toggleCurrency() {
    currentCurrency = currentCurrency === 'KES' ? 'USD' : 'KES';
    apiClient.setCurrency(currentCurrency);
    updateCurrencyBanners();
    syncShippingZoneOptions();
    await Promise.all([refreshProducts(), refreshCart(), refreshBlogPosts()]);
    if (blogOpen && !blogAdminMode && activeBlogSlug) {
      await openBlogModal(activeBlogSlug, lastBlogTrigger);
    }
    showToast(`Currency switched to ${currentCurrency}`);
  }

  // Add-to-cart FSM helpers
  function getAddState(productId) {
    if (!addBtnStates.has(productId)) {
      addBtnStates.set(productId, createAddToCartState('idle'));
    }
    return addBtnStates.get(productId);
  }

  function scheduleAddBtnReset(productId, effects) {
    const timerEffect = effects.find((ef) => ef.type === 'SCHEDULE_RESET');
    if (!timerEffect) return;
    if (addBtnTimers.has(productId)) {
      clearTimeout(addBtnTimers.get(productId));
    }
    const handle = setTimeout(() => {
      const cur = getAddState(productId);
      const resetRes = transitionAddToCart(cur, { type: 'TIMER_EXPIRED' });
      addBtnStates.set(productId, resetRes.state);
      addBtnTimers.delete(productId);
      renderProducts();
    }, timerEffect.delayMs);
    addBtnTimers.set(productId, handle);
  }

  async function handleAddToCart(product) {
    const current = getAddState(product.id);
    const clickRes = transitionAddToCart(current, {
      type: 'CLICK',
      inStock: product.stock > 0,
    });
    addBtnStates.set(product.id, clickRes.state);

    if (clickRes.state.status === 'sold_out') {
      renderProducts();
      announceSr(`${product.shortName} is sold out`);
      return;
    }
    if (!clickRes.effects.some((ef) => ef.type === 'ADD_ITEM')) {
      return; // double-click guard
    }

    renderProducts();
    const res = await apiClient.addCartItem({
      productId: product.id,
      quantity: 1,
      currency: currentCurrency,
    });

    if (res.ok && res.data) {
      cartSnapshot = res.data;
      const okRes = transitionAddToCart(clickRes.state, { type: 'SUCCESS' });
      addBtnStates.set(product.id, okRes.state);
      updateCartUI();
      trackEvent('add_to_cart', { productId: product.id, currency: currentCurrency });
      showToast(`Added ${product.shortName} to cart! ♡`);
      scheduleAddBtnReset(product.id, okRes.effects);
    } else {
      const failRes = transitionAddToCart(clickRes.state, { type: 'FAIL' });
      addBtnStates.set(product.id, failRes.state);
      showToast(formatApiError(res.error));
      scheduleAddBtnReset(product.id, failRes.effects);
    }
    renderProducts();
  }

  // Product Grid
  function renderProducts() {
    const grid = byId('product-grid');
    const statusEl = byId('search-status');
    const viewAllBtn = byId('view-all-btn');
    if (!grid) return;

    clearChildren(grid);
    if (statusEl) clearChildren(statusEl);

    const hasFilter = currentSearchQuery.length > 0 || activeCategory.length > 0;
    const displayed = hasFilter || showAllProducts ? catalogItems : catalogItems.slice(0, 4);

    if (viewAllBtn) {
      if (hasFilter) {
        viewAllBtn.classList.add('hidden');
      } else {
        viewAllBtn.classList.remove('hidden');
        viewAllBtn.textContent = showAllProducts
          ? '« show featured drops'
          : `» view all new arrivals (${catalogItems.length})`;
      }
    }

    if (statusEl && hasFilter) {
      statusEl.classList.remove('hidden');
      const labelText =
        catalogItems.length === 0
          ? currentSearchQuery
            ? `no cute matches found for "${currentSearchQuery}"`
            : `no items found in "${activeCategory}"`
          : `${catalogItems.length} cute item${catalogItems.length === 1 ? '' : 's'} found${
              activeCategory ? ` in ${activeCategory}` : ''
            }`;
      const msg = el('span', '', labelText);
      const clearBtn = el(
        'button',
        'ml-2 underline font-bold text-pinkink hover:text-ink cursor-pointer',
        'clear search'
      );
      clearBtn.type = 'button';
      clearBtn.id = 'clear-search-btn';
      clearBtn.addEventListener('click', () => {
        currentSearchQuery = '';
        activeCategory = '';
        const input = byId('search-input');
        if (input) input.value = '';
        refreshProducts();
      });
      statusEl.appendChild(msg);
      statusEl.appendChild(clearBtn);
    } else if (statusEl) {
      statusEl.classList.add('hidden');
    }

    if (!displayed.length) {
      const empty = el(
        'p',
        'col-span-full text-center text-xs py-6 font-mono',
        currentSearchQuery
          ? `no cute matches found for "${currentSearchQuery}" :(`
          : 'no cute items found :('
      );
      grid.appendChild(empty);
      return;
    }

    displayed.forEach((product) => {
      const card = el(
        'div',
        'product-card border-2 border-ink rounded-md p-2 bg-white flex flex-col justify-between shadow-[2px_2px_0_#222]'
      );

      const top = el('div');
      const thumb = el(
        'div',
        `${product.bg} border-1.5 border-ink rounded h-24 flex items-center justify-center relative mb-2 overflow-hidden`
      );
      const fallbackIcon = el('span', 'text-4xl drop-shadow-[1px_1px_0_#222] hidden', product.emoji);
      fallbackIcon.setAttribute('aria-hidden', 'true');
      if (product.imageUrl) {
        const img = doc.createElement('img');
        img.src = product.imageUrl;
        img.alt = product.name || product.shortName;
        img.loading = 'lazy';
        img.className = 'w-full h-full object-cover';
        img.addEventListener('error', () => {
          img.classList.add('hidden');
          fallbackIcon.classList.remove('hidden');
        }, { once: true });
        thumb.appendChild(img);
      } else {
        fallbackIcon.classList.remove('hidden');
      }
      const badge = el(
        'span',
        'absolute top-1 left-1 text-[9px] font-bold bg-white border border-ink px-1 rounded',
        product.badge
      );
      thumb.appendChild(fallbackIcon);
      thumb.appendChild(badge);

      const title = el('p', 'font-bold text-xs leading-tight', product.shortName);
      const price = el(
        'p',
        'font-mono text-sm text-ink/80 mb-2',
        formatMoney(product.priceCents, product.currency)
      );
      top.appendChild(thumb);
      top.appendChild(title);
      top.appendChild(price);

      const btnState = getAddState(product.id);
      const view = getAddToCartView(btnState);
      const btn = el(
        'button',
        'retro-btn w-full bg-bubblegum hover:bg-hotpink disabled:opacity-75 disabled:cursor-not-allowed text-[11px] font-bold py-1 rounded',
        view.label
      );
      btn.type = 'button';
      btn.disabled = view.disabled;
      btn.setAttribute('data-product-id', product.id);
      btn.setAttribute('aria-busy', view.ariaBusy ? 'true' : 'false');
      btn.setAttribute('aria-label', `${view.label} ${product.shortName}`);
      btn.addEventListener('click', () => handleAddToCart(product));

      card.appendChild(top);
      card.appendChild(btn);
      grid.appendChild(card);
    });
  }

  // Cart UI & Promo FSM
  function updatePromoUI() {
    const view = getPromoApplyView(promoFsm);
    const input = byId('promo-input');
    const applyBtn = byId('promo-apply-btn');
    const removeBtn = byId('promo-remove-btn');
    const errEl = byId('promo-error');
    const pillEl = byId('promo-applied-pill');

    if (input) {
      input.readOnly = view.inputReadOnly;
      if (view.ariaDescribedBy) {
        input.setAttribute('aria-describedby', view.ariaDescribedBy);
      } else {
        input.removeAttribute('aria-describedby');
      }
      if (promoFsm.status === 'applied' && promoFsm.appliedCode) {
        input.value = promoFsm.appliedCode;
      }
    }
    if (applyBtn) {
      applyBtn.textContent = view.label;
      applyBtn.disabled = view.disabled;
    }
    if (removeBtn) {
      removeBtn.classList.toggle('hidden', !view.showRemove);
    }
    if (errEl) {
      if (promoFsm.error) {
        errEl.textContent = promoFsm.error;
        errEl.classList.remove('hidden');
      } else {
        errEl.textContent = '';
        errEl.classList.add('hidden');
      }
    }
    if (pillEl) {
      if (promoFsm.status === 'applied' && promoFsm.appliedCode) {
        pillEl.textContent = `${promoFsm.appliedCode} -${Math.round(promoFsm.discountRate * 100)}%`;
        pillEl.classList.remove('hidden');
      } else {
        pillEl.textContent = '';
        pillEl.classList.add('hidden');
      }
    }
  }

  function updateShippingProgressUI() {
    const labelEl = byId('cart-shipping-label');
    const barEl = byId('cart-shipping-bar');
    if (!labelEl || !barEl) return;

    const threshold =
      cartSnapshot.freeShippingThresholdCents ||
      CURRENCY_CONFIG[cartSnapshot.currency].freeShippingThresholdCents;
    const subtotal = cartSnapshot.subtotalCents || 0;
    const remaining = Math.max(0, threshold - subtotal);
    const pct = Math.min(100, Math.round((subtotal / threshold) * 100));

    barEl.style.width = `${pct}%`;
    if (cartSnapshot.freeShippingEligible) {
      labelEl.textContent = '✨ Free shipping unlocked!';
    } else {
      labelEl.textContent = `Add ${formatMoney(remaining, cartSnapshot.currency)} more for free shipping`;
    }
  }

  function updateCartUI() {
    const countEl = byId('taskbar-cart-count');
    const subtotalEl = byId('cart-subtotal');
    const discountRow = byId('cart-discount-row');
    const discountEl = byId('cart-discount');
    const totalEl = byId('cart-total');
    const list = byId('cart-items');

    if (countEl) countEl.textContent = String(cartSnapshot.itemCount || 0);
    if (subtotalEl) subtotalEl.textContent = cartSnapshot.formattedSubtotal;
    if (discountRow && discountEl) {
      if (cartSnapshot.discountCents > 0 && cartSnapshot.promo) {
        discountRow.classList.remove('hidden');
        discountEl.textContent = cartSnapshot.formattedDiscount;
      } else {
        discountRow.classList.add('hidden');
        discountEl.textContent = formatMoney(0, cartSnapshot.currency);
      }
    }
    if (totalEl) totalEl.textContent = cartSnapshot.formattedTotal;

    updateShippingProgressUI();
    syncShippingZoneOptions();

    if (list) {
      clearChildren(list);
      if (!cartSnapshot.items.length) {
        const empty = el('p', 'text-center font-mono text-base text-ink/60 py-8', 'your bag is empty!');
        list.appendChild(empty);
      } else {
        cartSnapshot.items.forEach((item) => {
          const row = el(
            'div',
            'flex items-center justify-between border-2 border-ink rounded p-2 bg-pink-50/40 gap-2'
          );
          const left = el('div', 'flex items-center gap-2 min-w-0');
          const icon = el('span', 'text-2xl shrink-0', item.emoji);
          icon.setAttribute('aria-hidden', 'true');
          const meta = el('div', 'min-w-0');
          const name = el('p', 'font-bold text-xs truncate', item.name);
          const priceLine = el(
            'p',
            'font-mono text-xs',
            `${item.formattedUnitPrice} × ${item.quantity}`
          );
          meta.appendChild(name);
          meta.appendChild(priceLine);
          left.appendChild(icon);
          left.appendChild(meta);

          const actions = el('div', 'flex items-center gap-1 shrink-0');
          const rowBusy = cartBusyProductIds.has(item.productId);
          const runCartItemMutation = async (fn) => {
            if (cartBusyProductIds.has(item.productId)) return;
            cartBusyProductIds.add(item.productId);
            updateCartUI();
            try {
              const res = await fn();
              if (res.ok && res.data) {
                cartSnapshot = res.data;
              } else {
                showToast(formatApiError(res.error));
              }
            } finally {
              cartBusyProductIds.delete(item.productId);
              updateCartUI();
            }
          };
          const decBtn = el('button', 'win-btn text-xs disabled:opacity-50', '−');
          decBtn.type = 'button';
          decBtn.disabled = rowBusy;
          decBtn.setAttribute('aria-label', `Decrease quantity of ${item.name}`);
          decBtn.addEventListener('click', () =>
            runCartItemMutation(() =>
              apiClient.updateCartItem(item.productId, {
                quantity: item.quantity - 1,
                currency: currentCurrency,
              })
            )
          );
          const incBtn = el('button', 'win-btn text-xs disabled:opacity-50', '+');
          incBtn.type = 'button';
          incBtn.disabled = rowBusy;
          incBtn.setAttribute('aria-label', `Increase quantity of ${item.name}`);
          incBtn.addEventListener('click', () =>
            runCartItemMutation(() =>
              apiClient.updateCartItem(item.productId, {
                quantity: item.quantity + 1,
                currency: currentCurrency,
              })
            )
          );
          const rmBtn = el('button', 'win-btn text-xs disabled:opacity-50', '×');
          rmBtn.type = 'button';
          rmBtn.disabled = rowBusy;
          rmBtn.setAttribute('aria-label', `Remove ${item.name} from cart`);
          rmBtn.addEventListener('click', () =>
            runCartItemMutation(() =>
              apiClient.removeCartItem(item.productId, {
                currency: currentCurrency,
              })
            )
          );
          actions.appendChild(decBtn);
          actions.appendChild(incBtn);
          actions.appendChild(rmBtn);

          row.appendChild(left);
          row.appendChild(actions);
          list.appendChild(row);
        });
      }
    }

    updatePromoUI();
  }

  function setCartOpen(open, triggerEl = null) {
    const modal = byId('cart-modal');
    if (!modal) return;
    cartOpen = open;
    if (open) {
      lastCartTrigger = triggerEl || doc.activeElement;
      modal.classList.remove('hidden');
      modal.classList.add('flex');
      const closeBtn = byId('cart-close-btn');
      if (closeBtn) closeBtn.focus();
    } else {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
      if (lastCartTrigger && typeof lastCartTrigger.focus === 'function') {
        lastCartTrigger.focus();
      }
    }
  }

  function toggleCart(triggerEl = null) {
    setCartOpen(!cartOpen, triggerEl);
  }

  async function handlePromoSubmit(e) {
    e.preventDefault();
    const input = byId('promo-input');
    const rawCode = input ? input.value : '';
    const clickRes = transitionPromoApply(promoFsm, { type: 'CLICK', code: rawCode });
    promoFsm = clickRes.state;

    const validateEffect = clickRes.effects.find((ef) => ef.type === 'VALIDATE_PROMO');
    if (!validateEffect) {
      updatePromoUI();
      return;
    }

    updatePromoUI();
    const res = await apiClient.applyPromo({ code: rawCode, currency: currentCurrency });
    if (res.ok && res.data && res.data.promo) {
      cartSnapshot = res.data;
      promoFsm = transitionPromoApply(promoFsm, {
        type: 'VALID',
        code: res.data.promo.code,
        discountRate: res.data.promo.discountRate,
      }).state;
      showToast(`Code ${res.data.promo.code} applied! -10% ♡`);
    } else {
      const errMsg = formatApiError(res.error);
      promoFsm = transitionPromoApply(promoFsm, {
        type: 'INVALID',
        error: errMsg,
      }).state;
      if (res.status >= 500 || res.status === 0 || res.status === 408) {
        showToast(errMsg);
      }
    }
    updateCartUI();
  }

  async function handlePromoRemove() {
    const res = await apiClient.removePromo({ currency: currentCurrency });
    if (res.ok && res.data) {
      promoFsm = transitionPromoApply(promoFsm, { type: 'REMOVE' }).state;
      cartSnapshot = res.data;
      const input = byId('promo-input');
      if (input) input.value = '';
      updateCartUI();
      showToast('Promo code removed.');
    } else {
      showToast(formatApiError(res.error));
    }
  }

  async function handleCheckout() {
    const zoneSel = byId('cart-shipping-zone');
    const shippingZone = zoneSel ? zoneSel.value : undefined;
    const { effects } = dispatchCheckout({
      type: 'START_ORDER',
      itemCount: cartSnapshot.itemCount || 0,
      currency: currentCurrency,
      shippingZone,
    });
    const callEf = effects.find((ef) => ef.type === 'CALL_CHECKOUT');
    if (!callEf) return;

    const res = await apiClient.createCheckoutSession({
      currency: callEf.currency,
      shippingZone: callEf.shippingZone,
    });
    if (res.ok && res.data) {
      promoFsm = createPromoApplyState();
      const input = byId('promo-input');
      if (input) input.value = '';
      await Promise.all([refreshCart(), refreshProducts()]);
      setCartOpen(false);
      trackEvent('checkout_start', { orderId: res.data.orderId, currency: currentCurrency });
      showToast(`Order ${res.data.orderId} placed (${res.data.formattedTotal})! xoxo dollhouse ♡`);
      dispatchCheckout({ type: 'ORDER_CREATED', order: res.data });
    } else {
      dispatchCheckout({ type: 'ORDER_FAIL', error: formatApiError(res.error) });
    }
  }

  // Audio Player & Playlist
  function stopProgress() {
    if (progressInterval !== null) {
      clearInterval(progressInterval);
      progressInterval = null;
    }
  }

  function startProgress() {
    stopProgress();
    progressInterval = setInterval(() => {
      if (playerState.status !== 'playing') return;
      playerState = transitionPlayer(playerState, { type: 'TICK', step: 2 }).state;
      const bar = byId('np-progress');
      if (bar) bar.style.width = `${playerState.progressPct}%`;
    }, 400);
  }

  const isRealBrowser = Boolean(
    win && typeof win.Audio === 'function' && !/jsdom/i.test(win.navigator?.userAgent || '')
  );
  const audioEl = isRealBrowser ? new win.Audio() : null;
  if (audioEl) {
    audioEl.preload = 'none';
  }
  let audioLoadSeq = 0;

  function resolveTrackAudioUrl(track) {
    if (track && track.audioUrl) return track.audioUrl;
    if (!track) return '';
    const slug = track.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return `/assets/audio/${track.num}-${slug}.mp3`;
  }

  function handleAudioReady() {
    if (playerState.status !== 'loading') return;
    const res = transitionPlayer(playerState, { type: 'AUDIO_READY' });
    playerState = res.state;
    applyPlayerEffects(res.effects);
    updatePlayerUI();
    if (audioEl) {
      audioEl.play().catch(() => {});
    }
  }

  function handleAudioError() {
    if (playerState.status !== 'loading' && playerState.status !== 'playing') return;
    const res = transitionPlayer(
      playerState.status === 'loading' ? playerState : { ...playerState, status: 'loading' },
      { type: 'AUDIO_ERROR' }
    );
    playerState = res.state;
    applyPlayerEffects(res.effects);
    updatePlayerUI();
    showToast('Track unavailable — try another song!');
  }

  function loadTrackAsync(trackIndex) {
    const track = playlistTracks[trackIndex] || playlistTracks[0];
    if (!audioEl || !track) {
      handleAudioReady();
      return;
    }
    const seq = ++audioLoadSeq;
    const url = resolveTrackAudioUrl(track);
    const onReady = () => {
      if (seq !== audioLoadSeq) return;
      cleanup();
      handleAudioReady();
    };
    const onErr = () => {
      if (seq !== audioLoadSeq) return;
      cleanup();
      handleAudioError();
    };
    const cleanup = () => {
      audioEl.removeEventListener('canplay', onReady);
      audioEl.removeEventListener('loadeddata', onReady);
      audioEl.removeEventListener('error', onErr);
    };
    audioEl.pause();
    audioEl.addEventListener('canplay', onReady, { once: true });
    audioEl.addEventListener('loadeddata', onReady, { once: true });
    audioEl.addEventListener('error', onErr, { once: true });
    audioEl.src = url;
    audioEl.load();
  }

  function applyPlayerEffects(effects) {
    effects.forEach((ef) => {
      if (ef.type === 'START_PROGRESS') startProgress();
      if (ef.type === 'STOP_PROGRESS') {
        stopProgress();
        if (audioEl) audioEl.pause();
      }
      if (ef.type === 'LOAD_TRACK') loadTrackAsync(ef.trackIndex);
    });
  }

  function renderPlaylist() {
    const ul = byId('playlist-ul');
    if (!ul) return;
    clearChildren(ul);

    playlistTracks.forEach((track, idx) => {
      const isActive = idx === playerState.trackIndex;
      const li = el('li');
      const btn = el(
        'button',
        `w-full text-left flex items-center justify-between px-3 py-1.5 cursor-pointer hover:bg-pink-100 ${
          isActive ? 'bg-pink-200 font-bold' : ''
        }`
      );
      btn.type = 'button';
      btn.setAttribute('data-track-index', String(idx));
      btn.setAttribute('aria-current', isActive ? 'true' : 'false');

      const left = el('span', 'truncate', `${track.num}  ${track.title}`);
      const rightText = `${isActive && playerState.status === 'playing' ? '🔊 ' : ''}${track.duration}`;
      const right = el('span', 'shrink-0 ml-2', rightText);
      btn.appendChild(left);
      btn.appendChild(right);

      btn.addEventListener('click', () => {
        const res = transitionPlayer(playerState, {
          type: 'SELECT_TRACK',
          trackIndex: idx,
          asyncLoad: isRealBrowser,
        });
        playerState = res.state;
        applyPlayerEffects(res.effects);
        updatePlayerUI();
      });

      li.appendChild(btn);
      ul.appendChild(li);
    });
  }

  function updatePlayerUI() {
    const track = playlistTracks[playerState.trackIndex] || playlistTracks[0];
    const view = getPlayerButtonView(playerState);
    const titleEl = byId('np-title');
    const artistEl = byId('np-artist');
    const timeEl = byId('np-time');
    const barEl = byId('np-progress');
    const eqEl = byId('eq-bars');

    if (titleEl) titleEl.textContent = `${track.title}.mp3`;
    if (artistEl) artistEl.textContent = `by ${track.artist}`;
    if (timeEl) timeEl.textContent = `${view.label} • ${track.duration}`;
    if (barEl) barEl.style.width = `${playerState.progressPct}%`;
    if (eqEl) eqEl.classList.toggle('eq-playing', playerState.status === 'playing');

    doc.querySelectorAll('[data-action="play-pause"]').forEach((btn) => {
      btn.textContent = view.icon;
      btn.setAttribute('aria-pressed', view.ariaPressed);
      btn.setAttribute('aria-busy', view.ariaBusy);
      btn.setAttribute('aria-label', view.ariaLabel);
    });

    renderPlaylist();
  }

  // Start Menu FSM
  function updateStartMenuUI() {
    const view = getStartMenuView(startMenuFsm);
    const menu = byId('start-menu');
    const btn = byId('start-btn');
    if (menu) menu.classList.toggle('hidden', view.hidden);
    if (btn) {
      btn.setAttribute('aria-expanded', view.ariaExpanded);
      btn.setAttribute('aria-haspopup', view.ariaHasPopup);
    }
  }

  function dispatchStartMenu(event) {
    const res = transitionStartMenu(startMenuFsm, event);
    startMenuFsm = res.state;
    updateStartMenuUI();
    if (res.effects.some((ef) => ef.type === 'FOCUS_TRIGGER')) {
      const btn = byId('start-btn');
      if (btn) btn.focus();
    }
  }

  // Window Manager FSM
  function syncWindowsUI() {
    const tray = byId('minimized-tray');
    if (tray) clearChildren(tray);

    Object.entries(WINDOW_DOM_MAP).forEach(([winId, meta]) => {
      const elNode = byId(meta.elId);
      const view = getWindowView(windowMgr, winId);
      if (elNode) {
        elNode.classList.toggle('win-minimized', view.status === 'minimized');
        elNode.classList.toggle('win-closed', view.status === 'closed');
        const body = elNode.querySelector('.win-body');
        if (body) {
          body.setAttribute('aria-hidden', view.ariaHidden);
        }
        if (view.status === 'closed') {
          elNode.setAttribute('aria-hidden', 'true');
        } else {
          elNode.removeAttribute('aria-hidden');
        }
      }

      if (tray && view.status === 'minimized') {
        const chip = el(
          'button',
          'task-tab px-2 py-1 rounded-sm text-xs flex items-center gap-1 shrink-0 cursor-pointer',
          meta.label
        );
        chip.type = 'button';
        chip.setAttribute('data-restore-window', winId);
        chip.setAttribute('aria-pressed', 'false');
        chip.setAttribute('aria-label', `Restore ${meta.label} window`);
        chip.addEventListener('click', () => dispatchWindow({ type: 'CLICK_TASKBAR', windowId: winId }));
        tray.appendChild(chip);
      }
    });
  }

  function dispatchWindow(event) {
    const res = transitionWindow(windowMgr, event);
    windowMgr = res.state;
    syncWindowsUI();
    res.effects.forEach((ef) => {
      if (ef.type === 'TOAST') showToast(ef.message);
    });
  }

  function revealPromo() {
    const reveal = byId('promo-reveal');
    const okBtn = byId('msg-ok-btn');
    if (windowMgr.windows['new-message'] !== 'open') {
      dispatchWindow({ type: 'REOPEN_FROM_MENU', windowId: 'new-message' });
    }
    if (reveal) reveal.classList.remove('hidden');
    if (okBtn) okBtn.classList.add('hidden');
    showToast('Code Y2KBABE10 unlocked! ♡');
  }

  // Newsletter FSM
  function updateNewsletterUI() {
    const view = getNewsletterView(newsletterFsm);
    const btn = byId('club-submit-btn');
    const input = byId('club-email');
    const feedback = byId('club-feedback');

    if (btn) {
      btn.textContent = view.label;
      btn.disabled = view.disabled;
      btn.setAttribute('aria-busy', view.ariaBusy);
    }
    if (input && newsletterFsm.status === 'subscribed') {
      input.value = '';
    }
    if (feedback) {
      if (newsletterFsm.error) {
        feedback.textContent = newsletterFsm.error;
        feedback.className = 'text-[11px] font-bold text-red-700';
      } else if (newsletterFsm.message) {
        feedback.textContent = newsletterFsm.message;
        feedback.className = 'text-[11px] font-bold text-pinkink';
      } else {
        feedback.textContent = '';
        feedback.className = 'hidden';
      }
    }
  }

  async function handleClubSignup(e) {
    e.preventDefault();
    const input = byId('club-email');
    const rawEmail = input ? input.value : '';
    const subRes = transitionNewsletter(newsletterFsm, { type: 'SUBMIT', email: rawEmail });
    newsletterFsm = subRes.state;

    if (!subRes.effects.some((ef) => ef.type === 'SUBSCRIBE_EMAIL')) {
      updateNewsletterUI();
      return;
    }

    updateNewsletterUI();
    const res = await apiClient.subscribeNewsletter({ email: subRes.state.email });
    if (res.ok) {
      newsletterFsm = transitionNewsletter(newsletterFsm, { type: 'SUCCESS' }).state;
      showToast('Welcome to the Dollhouse VIP club! 💌');
    } else {
      const errMsg = formatApiError(res.error);
      newsletterFsm = transitionNewsletter(newsletterFsm, { type: 'FAIL', error: errMsg }).state;
      if (res.status === 429 || res.status >= 500) {
        showToast(errMsg);
      }
    }
    updateNewsletterUI();
  }

  // Search handler (250ms debounce on input + immediate on submit)
  async function runSearch(rawValue, { scroll = false, announce = false } = {}) {
    const input = byId('search-input');
    const check = sanitizeSearchQuery(rawValue);
    currentSearchQuery = check.value;
    if (input && !check.valid) {
      input.value = check.value;
      showToast(check.error);
    }
    await refreshProducts();
    if (scroll) {
      const target = byId('new-arrivals');
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ behavior: 'smooth' });
      }
    }
    if (announce && currentSearchQuery) {
      showToast(`Filtering shop for "${currentSearchQuery}"`);
    }
  }

  function handleSearchSubmit(e) {
    e.preventDefault();
    if (searchDebounceTimer !== null) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    const input = byId('search-input');
    runSearch(input ? input.value : '', { scroll: true, announce: true });
  }

  function handleSearchInput(e) {
    const val = e.target.value;
    if (searchDebounceTimer !== null) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      searchDebounceTimer = null;
      runSearch(val, { scroll: false, announce: false });
    }, 250);
  }

  // Wire Event Listeners
  const on = (elOrId, evt, handler) => {
    const node = typeof elOrId === 'string' ? byId(elOrId) : elOrId;
    if (node) node.addEventListener(evt, handler);
  };

  on('currency-toggle', 'click', toggleCurrency);
  on('sign-in-btn', 'click', (e) => openAuthModal(e.currentTarget));
  on('auth-modal-close', 'click', closeAuthModal);
  on('auth-tab-login', 'click', () => setAuthTab('login'));
  on('auth-tab-register', 'click', () => setAuthTab('register'));
  on('auth-tabs', 'keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = authFsm.tab === 'login' ? 'register' : 'login';
      setAuthTab(next);
      byId(next === 'login' ? 'auth-tab-login' : 'auth-tab-register')?.focus();
    }
  });
  on('toggle-login-pw', 'click', () => dispatchAuth({ type: 'TOGGLE_PW_VISIBILITY', field: 'login' }));
  on('toggle-reg-pw', 'click', () => dispatchAuth({ type: 'TOGGLE_PW_VISIBILITY', field: 'register' }));
  on('auth-login-form', 'submit', async (e) => {
    e.preventDefault();
    const { effects } = dispatchAuth({
      type: 'SUBMIT_LOGIN',
      email: byId('auth-login-email')?.value || '',
      password: byId('auth-login-password')?.value || '',
    });
    const callEf = effects.find((ef) => ef.type === 'CALL_LOGIN');
    if (!callEf) return;
    const res = await apiClient.login({ email: callEf.email, password: callEf.password });
    if (res.ok && res.data?.user) {
      currentUser = res.data.user;
      dispatchAuth({ type: 'AUTH_SUCCESS' });
      updateBlogAdminVisibility();
      await refreshCart();
      showToast(`Welcome back, ${currentUser.fullName}! ♡`);
    } else {
      showAuthError(formatApiError(res.error));
    }
  });
  on('auth-register-form', 'submit', async (e) => {
    e.preventDefault();
    const { effects } = dispatchAuth({
      type: 'SUBMIT_REGISTER',
      fullName: byId('auth-reg-name')?.value || '',
      email: byId('auth-reg-email')?.value || '',
      password: byId('auth-reg-password')?.value || '',
    });
    const callEf = effects.find((ef) => ef.type === 'CALL_REGISTER');
    if (!callEf) return;
    const res = await apiClient.register({
      email: callEf.email,
      password: callEf.password,
      fullName: callEf.fullName,
    });
    if (res.ok && res.data?.user) {
      currentUser = res.data.user;
      dispatchAuth({ type: 'AUTH_SUCCESS' });
      updateBlogAdminVisibility();
      await refreshCart();
      showToast(`Account created! Welcome, ${currentUser.fullName} ♡`);
    } else {
      showAuthError(formatApiError(res.error));
    }
  });
  on('auth-logout-btn', 'click', async () => {
    await apiClient.logout();
    currentUser = null;
    updateBlogAdminVisibility();
    dispatchAuth({ type: 'LOGOUT' });
    showToast('Signed out cleanly. See u soon! ♡');
  });
  on('dpa-export-btn', 'click', async () => {
    const res = await apiClient.exportMyData({ format: 'json' });
    const preview = byId('dpa-export-preview');
    if (res.ok && res.data && preview) {
      preview.textContent = JSON.stringify(res.data, null, 2);
      preview.classList.remove('hidden');
      showToast('Personal data exported (JSON).');
    } else {
      showAuthError(formatApiError(res.error));
    }
  });
  on('dpa-delete-btn', 'click', () => {
    dispatchAuth({ type: 'REQUEST_DELETE' });
    byId('dpa-delete-cancel-btn')?.focus();
  });
  on('dpa-delete-cancel-btn', 'click', () => {
    dispatchAuth({ type: 'CANCEL_DELETE' });
    byId('dpa-delete-btn')?.focus();
  });
  on('dpa-delete-confirm-btn', 'click', async () => {
    const { effects } = dispatchAuth({ type: 'CONFIRM_DELETE_START' });
    if (!effects.some((ef) => ef.type === 'CALL_SOFT_DELETE')) return;
    const res = await apiClient.deleteMyAccount();
    if (res.ok) {
      currentUser = null;
      updateBlogAdminVisibility();
      const preview = byId('dpa-export-preview');
      if (preview) preview.classList.add('hidden');
      dispatchAuth({ type: 'DELETE_SUCCESS' });
      showToast('Account deactivated (soft-deleted). Records preserved.');
    } else {
      showAuthError(formatApiError(res.error));
    }
  });

  on('cart-shipping-zone', 'change', () => syncShippingZoneOptions());
  on('checkout-modal-close', 'click', closeCheckoutModal);
  on('mpesa-phone-input', 'input', () => dispatchCheckout({ type: 'PHONE_INPUT' }));
  on('mpesa-pay-form', 'submit', async (e) => {
    e.preventDefault();
    const { effects } = dispatchCheckout({
      type: 'SUBMIT_MPESA',
      phoneE164: byId('mpesa-phone-input')?.value || '',
    });
    const callEf = effects.find((ef) => ef.type === 'CALL_MPESA');
    if (!callEf) return;
    const res = await apiClient.initiateMpesaStkPush({
      orderId: callEf.orderId,
      phoneE164: callEf.phoneE164,
      amountCents: callEf.amountCents,
    });
    if (res.ok && res.data) {
      const msg = `STK Push sent! Ref: ${res.data.checkoutRequestId} (status: ${res.data.status})`;
      dispatchCheckout({ type: 'MPESA_SUCCESS', message: msg });
      announceSr(msg);
      showToast('Check ur phone for the M-PESA PIN prompt!');
    } else {
      dispatchCheckout({
        type: 'PAYMENT_FAIL',
        code: res.error?.code,
        error: formatApiError(res.error),
      });
    }
  });
  on('stripe-pay-btn', 'click', async () => {
    const { effects } = dispatchCheckout({ type: 'SUBMIT_STRIPE' });
    const callEf = effects.find((ef) => ef.type === 'CALL_STRIPE');
    if (!callEf) return;
    const res = await apiClient.createStripeSession({ orderId: callEf.orderId });
    if (res.ok && res.data) {
      const msg = `Stripe session ready: ${res.data.paymentIntentId} — ${res.data.sessionUrl}`;
      dispatchCheckout({ type: 'STRIPE_SUCCESS', message: msg });
      announceSr(msg);
      showToast('Stripe Checkout session initialized!');
    } else {
      dispatchCheckout({
        type: 'PAYMENT_FAIL',
        code: res.error?.code,
        error: formatApiError(res.error),
      });
    }
  });
  on('join-now-btn', 'click', () => {
    const input = byId('club-email');
    if (input) input.focus();
    showToast('Drop ur email in the Join the Club box!');
  });
  on('smiley-btn', 'click', () => showToast('Have a cyber-cute day! ^_^'));

  // BKL-003: Keyboard Enter/Space on #tamagotchi-svg
  on('tamagotchi-svg', 'click', () => showToast('Beep boop! ur cyber pet says hi! ♡'));
  on('tamagotchi-svg', 'keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      showToast('Beep boop! ur cyber pet says hi! ♡');
    }
  });

  on('msg-ok-btn', 'click', revealPromo);
  on('taskbar-msg-btn', 'click', revealPromo);
  on('start-msg-btn', 'click', () => {
    revealPromo();
    dispatchStartMenu({ type: 'SELECT_ITEM' });
  });

  on('search-form', 'submit', handleSearchSubmit);
  on('search-input', 'input', handleSearchInput);
  on('view-all-btn', 'click', () => {
    showAllProducts = !showAllProducts;
    renderProducts();
  });

  // BKL-001: Quick Links category filtering via apiClient
  doc.querySelectorAll('[data-category]').forEach((link) => {
    link.addEventListener('click', async (e) => {
      e.preventDefault();
      activeCategory = link.getAttribute('data-category') || '';
      currentSearchQuery = '';
      const input = byId('search-input');
      if (input) input.value = '';
      await refreshProducts();
      const target = byId('new-arrivals');
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ behavior: 'smooth' });
      }
      if (activeCategory) {
        showToast(`Showing ${activeCategory}`);
      }
    });
  });

  on('club-form', 'submit', handleClubSignup);
  on('club-email', 'input', (e) => {
    newsletterFsm = transitionNewsletter(newsletterFsm, {
      type: 'INPUT_CHANGE',
      email: e.target.value,
    }).state;
    updateNewsletterUI();
  });

  on('promo-form', 'submit', handlePromoSubmit);
  on('promo-remove-btn', 'click', handlePromoRemove);
  on('promo-input', 'input', (e) => {
    promoFsm = transitionPromoApply(promoFsm, { type: 'INPUT_CHANGE', code: e.target.value }).state;
    updatePromoUI();
  });

  on('cart-close-btn', 'click', () => setCartOpen(false));
  on('taskbar-cart-btn', 'click', (e) => toggleCart(e.currentTarget));
  on('start-cart-btn', 'click', () => {
    dispatchStartMenu({ type: 'SELECT_ITEM' });
    setCartOpen(true, byId('taskbar-cart-btn'));
  });
  on('checkout-btn', 'click', handleCheckout);

  on('start-btn', 'click', () => dispatchStartMenu({ type: 'CLICK' }));
  on('start-restore-btn', 'click', () => {
    dispatchWindow({ type: 'RESTORE_ALL' });
    dispatchStartMenu({ type: 'SELECT_ITEM' });
  });
  on('taskbar-restore-btn', 'click', () => {
    dispatchWindow({ type: 'RESTORE_ALL' });
    dispatchStartMenu({ type: 'SELECT_ITEM' });
  });
  on('start-shutdown-btn', 'click', () => {
    showToast('Shutting down... jk stay online 4ever! ♡');
    dispatchStartMenu({ type: 'SELECT_ITEM' });
  });

  on('upload-pics-btn', 'click', () => showToast('Upload modal ready! Tag @dollhouse to get featured 📸'));
  on('size-guide-btn', 'click', () => showToast('Size Guide: XS(0-2) • S(4-6) • M(8-10) • L(12-14)'));

  on('social-ig', 'click', (e) => { e.preventDefault(); showToast('IG: @dollhouse.y2k'); });
  on('social-tt', 'click', (e) => { e.preventDefault(); showToast('TikTok: @dollhouse'); });
  on('social-pin', 'click', (e) => { e.preventDefault(); showToast('Pin: dollhouse.world'); });

  on('blog-open-all-btn', 'click', (e) => openBlogModal(blogPosts[0]?.slug || '', e.currentTarget));
  on('blog-modal-close', 'click', closeBlogModal);
  on('blog-admin-new-btn', 'click', () => {
    if (!isBlogAdmin()) return;
    blogAdminMode = true;
    byId('blog-admin-error')?.classList.add('hidden');
    renderBlogModalContent(null);
    byId('blog-admin-title')?.focus();
  });
  on('blog-admin-cancel', 'click', () => {
    blogAdminMode = false;
    byId('blog-admin-error')?.classList.add('hidden');
    const post = blogPosts.find((p) => p.slug === activeBlogSlug) || blogPosts[0] || null;
    renderBlogModalContent(post);
  });
  on('blog-admin-form', 'submit', async (e) => {
    e.preventDefault();
    const errEl = byId('blog-admin-error');
    const payload = {
      title: byId('blog-admin-title')?.value || '',
      category: byId('blog-admin-category')?.value || 'style',
      excerpt: byId('blog-admin-excerpt')?.value || '',
      body: byId('blog-admin-body')?.value || '',
      currency: currentCurrency,
    };
    const res = await apiClient.createBlogPost(payload);
    if (res.ok && res.data) {
      if (errEl) errEl.classList.add('hidden');
      const form = byId('blog-admin-form');
      if (form) form.reset();
      blogAdminMode = false;
      activeBlogSlug = res.data.slug;
      await refreshBlogPosts();
      renderBlogModalContent(res.data);
      showToast('Blog post published! ✎');
    } else if (errEl) {
      errEl.textContent = formatApiError(res.error);
      errEl.classList.remove('hidden');
    }
  });

  // BKL-006: Wire Footer Help & Legal links to Win98 reader modal
  doc.querySelectorAll('[data-info-doc]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      openInfoModal(link.getAttribute('data-info-doc') || 'faq', link);
    });
  });
  on('info-modal-close', 'click', closeInfoModal);

  doc.querySelectorAll('[data-win-min]').forEach((btn) => {
    btn.addEventListener('click', () => dispatchWindow({ type: 'CLICK_MINIMIZE', windowId: btn.getAttribute('data-win-min') }));
  });
  doc.querySelectorAll('[data-win-max]').forEach((btn) => {
    btn.addEventListener('click', () => showToast(btn.getAttribute('data-max-toast') || 'Already maximized babe!'));
  });
  doc.querySelectorAll('[data-win-close]').forEach((btn) => {
    btn.addEventListener('click', () => dispatchWindow({ type: 'CLICK_CLOSE', windowId: btn.getAttribute('data-win-close') }));
  });

  doc.querySelectorAll('[data-action="play-pause"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const res = transitionPlayer(playerState, { type: 'CLICK', asyncLoad: isRealBrowser });
      playerState = res.state;
      applyPlayerEffects(res.effects);
      updatePlayerUI();
    });
  });
  doc.querySelectorAll('[data-action="prev-track"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const res = transitionPlayer(playerState, { type: 'PREV_TRACK' });
      playerState = res.state;
      applyPlayerEffects(res.effects);
      updatePlayerUI();
    });
  });
  doc.querySelectorAll('[data-action="next-track"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const res = transitionPlayer(playerState, { type: 'NEXT_TRACK' });
      playerState = res.state;
      applyPlayerEffects(res.effects);
      updatePlayerUI();
    });
  });

  // Global keyboard (Escape + BKL-003 Cart Focus Trap) & click-outside handlers
  const handleDocumentClick = (e) => {
    if (startMenuFsm.status === 'open') {
      const menu = byId('start-menu');
      const startBtn = byId('start-btn');
      if (menu && startBtn && !menu.contains(e.target) && !startBtn.contains(e.target)) {
        dispatchStartMenu({ type: 'CLICK_OUTSIDE' });
      }
    }
    const cartModal = byId('cart-modal');
    if (cartOpen && cartModal && e.target === cartModal) {
      setCartOpen(false);
    }
    const infoModal = byId('info-modal');
    if (infoOpen && infoModal && e.target === infoModal) {
      closeInfoModal();
    }
    const blogModal = byId('blog-modal');
    if (blogOpen && blogModal && e.target === blogModal) {
      closeBlogModal();
    }
    const authModal = byId('auth-modal');
    if (authOpen && authModal && e.target === authModal) {
      closeAuthModal();
    }
    const checkoutModal = byId('checkout-modal');
    if (checkoutOpen && checkoutModal && e.target === checkoutModal) {
      closeCheckoutModal();
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      if (checkoutOpen) {
        closeCheckoutModal();
      } else if (authOpen) {
        closeAuthModal();
      } else if (blogOpen) {
        closeBlogModal();
      } else if (infoOpen) {
        closeInfoModal();
      } else if (cartOpen) {
        setCartOpen(false);
      } else if (startMenuFsm.status === 'open') {
        dispatchStartMenu({ type: 'ESCAPE' });
      }
      return;
    }

    // Focus trap inside active modal
    if (e.key === 'Tab' && (checkoutOpen || authOpen || blogOpen || infoOpen || cartOpen)) {
      const modalId = checkoutOpen
        ? 'checkout-modal'
        : authOpen
        ? 'auth-modal'
        : blogOpen
        ? 'blog-modal'
        : infoOpen
        ? 'info-modal'
        : 'cart-modal';
      const modal = byId(modalId);
      if (!modal) return;
      const focusable = Array.from(
        modal.querySelectorAll('button:not([disabled]):not(.hidden), input:not([disabled]):not([readonly]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')
      ).filter((node) => node.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && doc.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && doc.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  doc.addEventListener('click', handleDocumentClick);
  doc.addEventListener('keydown', handleKeyDown);

  // Live Clock Controller
  const clockEl = byId('live-clock');
  const clock = createClockController((formatted) => {
    if (clockEl) clockEl.textContent = formatted;
  }, 1000);

  // Bootstrap from apiClient
  async function bootstrap() {
    updateCurrencyBanners();
    updateStartMenuUI();
    syncWindowsUI();
    updateNewsletterUI();
    updateCartUI();
    renderBlogList();
    clock.start();

    const [prodRes, cartRes, blogRes, msgRes] = await Promise.all([
      apiClient.getProducts({ currency: currentCurrency }),
      apiClient.getCart({ currency: currentCurrency }),
      typeof apiClient.getBlogPosts === 'function'
        ? apiClient.getBlogPosts({ currency: currentCurrency }).catch(() => ({ ok: false }))
        : Promise.resolve({ ok: true, data: { items: SEED_BLOG_POSTS } }),
      apiClient.getLatestMessage(),
    ]);
    if (typeof apiClient.getCsrfToken === 'function') {
      const csrfRes = await apiClient.getCsrfToken().catch(() => null);
      if (!runtimeConfig.useMockApi && csrfRes && csrfRes.ok && csrfRes.data?.user) {
        currentUser = csrfRes.data.user;
        authFsm = transitionAuthFsm(authFsm, { type: 'AUTH_SUCCESS' }).state;
        updateAuthUI();
        updateBlogAdminVisibility();
      }
    }

    if (prodRes.ok && prodRes.data && Array.isArray(prodRes.data.items)) {
      catalogItems = prodRes.data.items;
      renderProducts();
    }
    if (cartRes.ok && cartRes.data) {
      cartSnapshot = cartRes.data;
      if (cartSnapshot.promo && cartSnapshot.promo.code) {
        promoFsm = transitionPromoApply(
          transitionPromoApply(promoFsm, { type: 'CLICK', code: cartSnapshot.promo.code }).state,
          {
            type: 'VALID',
            code: cartSnapshot.promo.code,
            discountRate: cartSnapshot.promo.discountRate || 0.1,
          }
        ).state;
      }
      updateCartUI();
    }
    if (blogRes.ok && blogRes.data && Array.isArray(blogRes.data.items)) {
      blogPosts = blogRes.data.items;
      renderBlogList();
    } else if (!blogRes.ok) {
      blogPosts = SEED_BLOG_POSTS.map((p) => ({ ...p }));
      renderBlogList();
      showToast('Using offline blog backup ✎');
    }
    if (!msgRes.ok || msgRes.status === 204 || !msgRes.data) {
      // T3 §4: Suppress announcement popup on HTTP 204 or failure
      dispatchWindow({ type: 'CLICK_CLOSE', windowId: 'new-message' });
    }
  }

  function teardown() {
    clock.stop();
    stopProgress();
    if (audioEl) {
      audioLoadSeq += 1;
      audioEl.pause();
      audioEl.removeAttribute('src');
    }
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (searchDebounceTimer !== null) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    addBtnTimers.forEach((handle) => clearTimeout(handle));
    addBtnTimers.clear();
    doc.removeEventListener('click', handleDocumentClick);
    doc.removeEventListener('keydown', handleKeyDown);
  }

  const ready = bootstrap();
  return { teardown, ready, apiClient };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const start = () => {
    const controller = initDollhouseApp(document);
    window.__dollhouseCleanup = controller.teardown;
    window.addEventListener('beforeunload', controller.teardown, { once: true });
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
}
