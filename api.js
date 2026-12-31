/* ============================================================================
   AVAI (அவை) — Shared API Client, Auth, XSS Helper & Offline Queue
   ============================================================================ */
(function (global) {
  'use strict';

  const QUEUE_KEY = 'avai_offline_queue';
  const TOKEN_KEY = 'avai_session_token';
  const USER_KEY = 'avai_session_user';
  const BOOT_CACHE_KEY = 'avai_public_bootstrap';

  function esc(val) {
    return String(val === null || val === undefined ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getApiUrl() {
    const cfgUrl = (global.AVAI_CONFIG && global.AVAI_CONFIG.API_URL || '').trim();
    return cfgUrl || "https://script.google.com/macros/s/AKfycbxy2HjdxfqttSjKr8KS92-SkY2LKT8UDLuO3aIsSI2Kl8EKdzNQP8MMe8ru2tg_aqq3gw/exec";
  }

  function isConfigured() {
    const url = getApiUrl();
    return Boolean(url && url.startsWith('https://script.google.com/'));
  }

  function getToken() {
    try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
  }

  function getUser() {
    try {
      const raw = sessionStorage.getItem(USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function saveSession(token, user) {
    try {
      sessionStorage.setItem(TOKEN_KEY, token || '');
      sessionStorage.setItem(USER_KEY, JSON.stringify(user || null));
    } catch (e) {}
  }

  function clearSession() {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(USER_KEY);
    } catch (e) {}
  }

  async function call(action, payload) {
    const url = getApiUrl();
    if (!isConfigured()) {
      return {
        success: false,
        unconfigured: true,
        error: 'Backend API_URL is not configured yet. Update frontend/config.js with your Apps Script Web App URL.'
      };
    }

    const body = Object.assign({ action: action, token: getToken() }, payload || {});
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' }, // Avoids CORS OPTIONS preflight on GAS
        body: JSON.stringify(body)
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      if (json && json.code === 401) {
        clearSession();
      }
      return json;
    } catch (err) {
      return { success: false, offline: !navigator.onLine, error: err.message || 'Network error' };
    }
  }

  async function loadPublicBootstrap() {
    let cached = null;
    try {
      const raw = localStorage.getItem(BOOT_CACHE_KEY);
      if (raw) cached = JSON.parse(raw);
    } catch (e) {}

    if (!isConfigured()) {
      return cached || {
        success: true,
        unconfigured: true,
        school: {
          name: (global.AVAI_CONFIG && global.AVAI_CONFIG.DEFAULT_SCHOOL_NAME) || 'AVAI',
          tagline: (global.AVAI_CONFIG && global.AVAI_CONFIG.DEFAULT_TAGLINE) || 'Beyond Points. Beyond Competitions. Every Student Matters.',
          academicYear: '',
          logoUrl: '',
          leaderPhotoUrl: '',
          leaderTitle: 'Principal',
          secondarySignTitle: 'House Coordinator'
        },
        houses: [],
        dimensions: [
          'Academic Excellence',
          'Sports & Physical Achievement',
          'Arts & Creative Talent',
          'Leadership & Responsibility',
          'Teamwork & Community Service',
          'Personal Growth & Improvement'
        ]
      };
    }

    const res = await call('getPublicBootstrap');
    if (res && res.success) {
      try { localStorage.setItem(BOOT_CACHE_KEY, JSON.stringify(res)); } catch (e) {}
      return res;
    }
    return cached || res;
  }

  /* ── Offline Submission Queue ── */
  function getQueue() {
    try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch (e) { return []; }
  }

  function enqueue(item) {
    const q = getQueue();
    q.push({ id: 'Q-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6), data: item, ts: Date.now() });
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); } catch (e) {}
    return q.length;
  }

  async function flushQueue() {
    if (!navigator.onLine || !isConfigured() || !getToken()) return { synced: 0, remaining: getQueue().length };
    const q = getQueue();
    if (!q.length) return { synced: 0, remaining: 0 };

    const remaining = [];
    let synced = 0;
    for (let i = 0; i < q.length; i++) {
      const res = await call('submitPoint', { data: q[i].data });
      if (res && res.success) synced++;
      else remaining.push(q[i]);
    }
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining)); } catch (e) {}
    return { synced: synced, remaining: remaining.length };
  }

  /* ── Toast Notification ── */
  let toastTimer = null;
  function toast(message, type) {
    let el = document.getElementById('avai-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'avai-toast';
      el.className = 'avai-toast';
      document.body.appendChild(el);
    }
    el.textContent = String(message || '');
    el.dataset.type = type || 'info';
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 3200);
  }

  function formatDate(isoOrDate) {
    if (!isoOrDate) return '—';
    const d = new Date(isoOrDate);
    if (isNaN(d.getTime())) return String(isoOrDate);
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function formatDateTime(isoOrDate) {
    if (!isoOrDate) return '—';
    const d = new Date(isoOrDate);
    if (isNaN(d.getTime())) return String(isoOrDate);
    return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function registerSW() {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function () {});
      });
    }
  }

  global.AVAI = {
    esc: esc,
    getApiUrl: getApiUrl,
    isConfigured: isConfigured,
    getToken: getToken,
    getUser: getUser,
    saveSession: saveSession,
    clearSession: clearSession,
    call: call,
    loadPublicBootstrap: loadPublicBootstrap,
    getQueue: getQueue,
    enqueue: enqueue,
    flushQueue: flushQueue,
    toast: toast,
    formatDate: formatDate,
    formatDateTime: formatDateTime,
    registerSW: registerSW
  };
})(window);
