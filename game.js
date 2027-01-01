/* ==========================================================================
   ERASER SHOVE — Final Bell (browser client)
   Canvas renderer, input, audio, HUD, lobby / desk-lobby UI and online netcode.
   All gameplay rules live in sim.js (window.EraserSim), shared with server.js.
   Solo drives the simulation locally; online renders authoritative snapshots.
   ========================================================================== */
(() => {
  'use strict';

  const Sim = window.EraserSim;
  if (!Sim) return;
  const {
    TAU, W, H, ASPECT, CX, CY, START_HW, START_HH, R, DASH_COOLDOWN,
    SHRINK_WARN, SHRINK_TIMES, POWERUPS, PICKUP_ICON_R, PICKUP_TELEGRAPH, PICKUP_LIFETIME, STEP
  } = Sim;
  const PROTOCOL_VERSION = 1;
  const INTERP_DELAY = 0.1; // seconds of interpolation buffer for remote players

  // -------------------------------------------------------------------------
  // Characters (sim owns ids/names/colors; sprites + roles are client-only)
  // -------------------------------------------------------------------------
  const CHARACTERS = [
    { id: 'lime',   name: 'Lime',   role: 'Team Captain',  color: '#ccff00', dark: '#8fbf00', light: '#ecff8f', sprite: 'assets/characters/lime.png' },
    { id: 'cyan',   name: 'Cyan',   role: 'Tech Whiz',     color: '#19e3ff', dark: '#0b97ba', light: '#9bf3ff', sprite: 'assets/characters/cyan.png' },
    { id: 'orange', name: 'Orange', role: 'Sports Ace',    color: '#ff8a1f', dark: '#c35a00', light: '#ffc284', sprite: 'assets/characters/orange.png' },
    { id: 'pink',   name: 'Pink',   role: 'Art Club',      color: '#ff5ca8', dark: '#c42b75', light: '#ffb2d4', sprite: 'assets/characters/pink.png' },
    { id: 'violet', name: 'Violet', role: 'Strategist',    color: '#9b6cff', dark: '#6439cc', light: '#d2bcff', sprite: 'assets/characters/violet.png' },
    { id: 'yellow', name: 'Yellow', role: 'Class Clown',   color: '#ffe14a', dark: '#bf990c', light: '#fff4ad', sprite: 'assets/characters/yellow.png' }
  ];
  const CHARS_BY_ID = Object.fromEntries(CHARACTERS.map((c) => [c.id, c]));
  const MOVE_KEYS = {
    left: ['KeyA', 'ArrowLeft'],
    right: ['KeyD', 'ArrowRight'],
    up: ['KeyW', 'ArrowUp'],
    down: ['KeyS', 'ArrowDown']
  };

  // -------------------------------------------------------------------------
  // DOM
  // -------------------------------------------------------------------------
  const $ = (id) => document.getElementById(id);

  const lobby = $('lobby');
  const menuScroll = $('menuScroll');
  const creditsPage = $('creditsPage');
  const creditsJumpBtn = $('creditsJumpBtn');
  const deskLobbyEl = $('deskLobby');
  const gameScreen = $('gameScreen');
  const stageWrap = $('stageWrap');
  const stage = $('stage');
  const canvas = $('gameCanvas');
  const ctx = canvas.getContext('2d');

  const playBtn = $('playBtn');
  const chosenName = $('chosenName');
  const characterGrid = $('characterGrid');
  const brandLink = $('brandLink');
  const howBtn = $('howBtn');
  const soundBtn = $('soundBtn');

  // Online desks (main lobby section)
  const createDeskBtn = $('createDeskBtn');
  const joinDeskForm = $('joinDeskForm');
  const deskCodeInput = $('deskCodeInput');
  const joinDeskBtn = $('joinDeskBtn');
  const deskMainMsg = $('deskMainMsg');

  // Match counters (main menu)
  const statTotal = $('statTotal');
  const statSolo = $('statSolo');
  const statFriends = $('statFriends');

  // Room lobby
  const deskRoomCode = $('deskRoomCode');
  const copyCodeBtn = $('copyCodeBtn');
  const leaveDeskBtn = $('leaveDeskBtn');
  const copyCodeStatus = $('copyCodeStatus');
  const deskShareUrl = $('deskShareUrl');
  const deskSeats = $('deskSeats');
  const deskLobbyMsg = $('deskLobbyMsg');
  const deskLobbyStatus = $('deskLobbyStatus');
  const startDeskBtn = $('startDeskBtn');

  // HUD
  const timeValue = $('timeValue');
  const aliveValue = $('aliveValue');
  const shrinkBox = $('shrinkBox');
  const shrinkLabel = $('shrinkLabel');
  const shrinkValue = $('shrinkValue');
  const shrinkFill = $('shrinkFill');
  const roster = $('roster');
  const countdownEl = $('countdown');
  const killFeed = $('killFeed');

  const powerStrip = $('powerStrip');
  const powerBuff = $('powerBuff');
  const powerBuffIcon = $('powerBuffIcon');
  const powerBuffName = $('powerBuffName');
  const powerBuffTime = $('powerBuffTime');
  const powerBuffFill = $('powerBuffFill');
  const powerTurbo = $('powerTurbo');
  const powerTape = $('powerTape');

  const joystick = $('joystick');
  const joystickKnob = $('joystickKnob');
  const dashBtn = $('dashBtn');
  const dashPips = $('dashPips');

  const resultOverlay = $('resultOverlay');
  const resultCard = resultOverlay.querySelector('.result-card');
  const confettiEl = $('confetti');
  const championBadge = $('championBadge');
  const championImg = $('championImg');
  const resultTitle = $('resultTitle');
  const resultSub = $('resultSub');
  const statKos = $('statKos');
  const statTime = $('statTime');
  const statPlace = $('statPlace');
  const placementList = $('placementList');
  const rematchBtn = $('rematchBtn');
  const changeBtn = $('changeBtn');
  const resultFeedback = $('resultFeedback');

  const howModal = $('howModal');
  const howClose = $('howClose');
  const howOk = $('howOk');

  const POWER_ICON_SVG = {
    spring: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4.5h13l-9 4h11l-9 4h11l-9 4h10"/><path d="M7 20.5h8"/></svg>',
    rubber: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"><rect x="3.5" y="7" width="17" height="11" rx="3.4"/><path d="M8.5 7v11M15.5 7v11"/></svg>',
    glue: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M9 3h6v3.2l2 2.8V19a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9l2-2.8V3Z"/><path d="M11 12.5h2v4h-2z" fill="currentColor" stroke="none"/></svg>'
  };

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------
  let mode = 'solo';       // 'solo' | 'online'
  let screen = 'lobby';    // 'lobby' | 'deskLobby' | 'game'
  let state = 'lobby';     // 'lobby' | 'deskLobby' | 'countdown' | 'playing' | 'finishing' | 'roundEnd'
  let selectedId = 'lime';
  let humanId = 'lime';    // local player's Ink (solo: selected Ink; online: seat)
  let sim = null;          // local simulation instance (solo only)
  let soloSnap = null;     // latest solo snapshot
  let lastSoloDebug = null;
  let view = null;         // snapshot currently rendered (solo: live; online: interpolated)
  let resultSnap = null;   // frozen snapshot for the results overlay
  let lastCount = 3;

  let fallers = [];
  let particles = [];
  let floatTexts = [];
  let shake = 0;

  let DPR = 1;
  let lastTs = 0;

  const keys = new Set();
  const joy = { active: false, id: null, x: 0, y: 0, cx: 0, cy: 0, max: 36 };
  const spriteImages = {};
  let rosterChips = {};
  const hudCache = { time: '', alive: '', label: '', value: '', fill: '', mode: 'none', key: '' };
  const powerHudCache = { any: null, buff: null, time: '', turbo: null, tape: null };
  const feedTimers = [];
  let audioCtx = null;
  let noiseBuffer = null;
  let muted = false;

  // Menu match counters (fetched from /api/stats, updated after each counted match)
  const menuStats = { total: 0, solo: 0, friends: 0 };
  let soloMatchRecorded = false;

  // Multiplayer session state (netcode + authoritative snapshot buffer)
  const mp = {
    ws: null,
    connecting: null,
    connectReject: null,
    status: 'idle',       // idle | connecting | open
    clientId: null,
    room: null,
    epoch: 0,
    seq: 0,
    latest: null,
    latestAt: 0,          // seconds (performance.now()/1000)
    buffer: [],
    localSmooth: null,
    dashSeq: 0,
    sentX: 0,
    sentY: 0,
    sentDash: 0,
    lastInputAt: 0,
    busyTimer: 0,
    copyTimer: 0,
    deskFocusInk: null
  };

  try {
    muted = localStorage.getItem('eraserShoveMuted') === '1';
  } catch (err) { /* storage unavailable */ }

  // -------------------------------------------------------------------------
  // Tiny helpers
  // -------------------------------------------------------------------------
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);

  function lerpAngle(a, b, t) {
    const d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
    return a + d * t;
  }

  function formatTime(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function ordinal(n) {
    if (n == null) return '—';
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  function roundRectPath(c, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
    c.beginPath();
    c.moveTo(x + rr, y);
    c.lineTo(x + w - rr, y);
    c.quadraticCurveTo(x + w, y, x + w, y + rr);
    c.lineTo(x + w, y + h - rr);
    c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    c.lineTo(x + rr, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - rr);
    c.lineTo(x, y + rr);
    c.quadraticCurveTo(x, y, x + rr, y);
    c.closePath();
  }

  function starPath(c, x, y, outer, inner, points) {
    c.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const radius = i % 2 === 0 ? outer : inner;
      const angle = -Math.PI / 2 + (i * Math.PI) / points;
      const px = x + Math.cos(angle) * radius;
      const py = y + Math.sin(angle) * radius;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
  }

  // -------------------------------------------------------------------------
  // Match counters (total / solo / play with friends)
  // -------------------------------------------------------------------------
  function formatStatCount(n) {
    const v = Math.max(0, Math.floor(Number(n) || 0));
    return v.toLocaleString('en-US');
  }

  function applyMenuStats(data) {
    if (!data) return;
    menuStats.total = Math.max(0, Math.floor(Number(data.total) || 0));
    menuStats.solo = Math.max(0, Math.floor(Number(data.solo) || 0));
    menuStats.friends = Math.max(0, Math.floor(Number(data.friends) || 0));
    if (!menuStats.total) menuStats.total = menuStats.solo + menuStats.friends;
    statTotal.textContent = formatStatCount(menuStats.total);
    statSolo.textContent = formatStatCount(menuStats.solo);
    statFriends.textContent = formatStatCount(menuStats.friends);
  }

  async function refreshStats() {
    if (!/^https?:$/.test(window.location.protocol)) return;
    try {
      const res = await fetch('/api/stats', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.ok) applyMenuStats(data);
    } catch (err) { /* static fallback or offline: keep the current numbers */ }
  }

  async function recordSoloMatch() {
    if (soloMatchRecorded) return;
    soloMatchRecorded = true;
    if (!/^https?:$/.test(window.location.protocol)) return;
    try {
      const res = await fetch('/api/stats/record', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'solo' })
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.ok) applyMenuStats(data);
    } catch (err) { /* ignore: the match still counts locally for this session */ }
  }

  // -------------------------------------------------------------------------
  // Menu scroll-snap (page 1 = main menu, page 2 = creators & feedback)
  // -------------------------------------------------------------------------
  function menuCanSnap() {
    if (screen !== 'lobby' || menuScroll.classList.contains('hidden')) return false;
    const h = menuScroll.clientHeight;
    if (h < 240) return false;
    return lobby.scrollHeight <= h + 2 && creditsPage.scrollHeight <= h + 2;
  }

  function updateMenuSnap() {
    menuScroll.classList.toggle('is-snappable', menuCanSnap());
  }

  function goToMenuPage(page) {
    const top = page > 0 ? menuScroll.clientHeight : 0;
    try {
      menuScroll.scrollTo({ top, behavior: REDUCED ? 'auto' : 'smooth' });
    } catch (err) {
      menuScroll.scrollTop = top;
    }
  }

  function initMenuScroll() {
    if (creditsJumpBtn) {
      creditsJumpBtn.addEventListener('click', () => {
        unlockAudio();
        playSound('click');
        goToMenuPage(1);
      });
    }
    let wheelLockUntil = 0;
    menuScroll.addEventListener('wheel', (event) => {
      if (screen !== 'lobby' || event.ctrlKey) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX) || event.deltaY === 0) return;
      if (!menuScroll.classList.contains('is-snappable')) return;
      event.preventDefault();
      const now = performance.now();
      if (now < wheelLockUntil) return;
      const h = menuScroll.clientHeight || 1;
      const current = menuScroll.scrollTop >= h * 0.5 ? 1 : 0;
      const target = current + (event.deltaY > 0 ? 1 : -1);
      if (target < 0 || target > 1) return;
      wheelLockUntil = now + 550;
      goToMenuPage(target);
    }, { passive: false });
  }

  // -------------------------------------------------------------------------
  // Audio (all synthesized, no files)
  // -------------------------------------------------------------------------
  function unlockAudio() {
    try {
      if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        audioCtx = new AC();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    } catch (err) { /* audio is optional */ }
  }

  function tone(freq, dur, opts = {}) {
    if (!audioCtx || muted) return;
    try {
      const t0 = audioCtx.currentTime + (opts.delay || 0);
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = opts.type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      if (opts.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t0 + dur);
      const vol = opts.vol == null ? 0.06 : opts.vol;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch (err) { /* ignore */ }
  }

  function noise(dur, opts = {}) {
    if (!audioCtx || muted) return;
    try {
      if (!noiseBuffer) {
        const len = Math.floor(audioCtx.sampleRate * 0.5);
        noiseBuffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }
      const t0 = audioCtx.currentTime + (opts.delay || 0);
      const src = audioCtx.createBufferSource();
      src.buffer = noiseBuffer;
      const filter = audioCtx.createBiquadFilter();
      filter.type = opts.type || 'bandpass';
      filter.Q.value = opts.q == null ? 0.8 : opts.q;
      filter.frequency.setValueAtTime(opts.from || 1600, t0);
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.to || 300), t0 + dur);
      const gain = audioCtx.createGain();
      const vol = opts.vol == null ? 0.06 : opts.vol;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(audioCtx.destination);
      src.start(t0);
      src.stop(t0 + dur + 0.03);
    } catch (err) { /* ignore */ }
  }

  function playSound(name) {
    if (!audioCtx || muted) return;
    switch (name) {
      case 'click':
        tone(540, 0.06, { type: 'triangle', vol: 0.035, to: 760 });
        break;
      case 'select':
        tone(430, 0.08, { type: 'triangle', vol: 0.045, to: 660 });
        break;
      case 'beep':
        tone(520, 0.11, { type: 'square', vol: 0.026 });
        break;
      case 'go':
        tone(880, 0.24, { type: 'square', vol: 0.034, to: 1320 });
        tone(1320, 0.24, { type: 'triangle', vol: 0.045 });
        break;
      case 'dash':
        noise(0.2, { vol: 0.065, from: 2400, to: 500, q: 0.7 });
        tone(320, 0.1, { type: 'sawtooth', vol: 0.016, to: 160 });
        break;
      case 'bump':
        tone(150, 0.13, { type: 'sine', vol: 0.12, to: 64 });
        noise(0.06, { vol: 0.04, type: 'lowpass', from: 700, to: 200, q: 0.6 });
        break;
      case 'fall':
        tone(720, 0.36, { type: 'sine', vol: 0.065, to: 140 });
        tone(240, 0.18, { type: 'triangle', vol: 0.03, to: 90, delay: 0.05 });
        break;
      case 'warn':
        tone(690, 0.085, { type: 'triangle', vol: 0.04 });
        tone(690, 0.085, { type: 'triangle', vol: 0.04, delay: 0.14 });
        break;
      case 'shrink':
        noise(0.42, { vol: 0.045, from: 1100, to: 180, q: 0.65 });
        tone(120, 0.38, { type: 'sine', vol: 0.055, to: 55 });
        break;
      case 'win': {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, i) => {
          tone(f, 0.3, { type: 'triangle', vol: 0.055, delay: i * 0.11 });
          tone(f * 2, 0.18, { type: 'sine', vol: 0.018, delay: i * 0.11 });
        });
        break;
      }
      case 'pickup':
        tone(660, 0.12, { type: 'triangle', vol: 0.05, to: 990 });
        tone(1320, 0.16, { type: 'sine', vol: 0.03, delay: 0.07 });
        break;
      case 'glue':
        tone(180, 0.13, { type: 'sine', vol: 0.045, to: 88 });
        noise(0.12, { vol: 0.03, type: 'lowpass', from: 520, to: 170, q: 0.6 });
        break;
      case 'tape':
        noise(0.09, { vol: 0.05, from: 2800, to: 950, q: 0.9 });
        tone(480, 0.1, { type: 'triangle', vol: 0.045, to: 780 });
        break;
      case 'expire':
        tone(520, 0.16, { type: 'sine', vol: 0.032, to: 340 });
        tone(390, 0.12, { type: 'triangle', vol: 0.018, to: 260, delay: 0.08 });
        break;
      default:
        break;
    }
  }

  function updateSoundBtn() {
    soundBtn.classList.toggle('muted', muted);
    soundBtn.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
    soundBtn.title = muted ? 'Unmute sound' : 'Mute sound';
  }

  function toggleSound() {
    muted = !muted;
    try {
      localStorage.setItem('eraserShoveMuted', muted ? '1' : '0');
    } catch (err) { /* ignore */ }
    updateSoundBtn();
    if (!muted) {
      unlockAudio();
      playSound('click');
    }
  }

  // -------------------------------------------------------------------------
  // Image loading & lobby character picker
  // -------------------------------------------------------------------------
  function loadImage(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function buildPicker() {
    characterGrid.innerHTML = CHARACTERS.map((c) => `
      <button type="button" class="char-card" role="radio" aria-checked="false" data-id="${c.id}" style="--c:${c.color}" aria-label="${c.name}, ${c.role}">
        <span class="char-check" aria-hidden="true">✓</span>
        <span class="char-art"><img src="${c.sprite}" alt="" draggable="false"></span>
        <span class="char-name">${c.name}</span>
        <span class="char-role">${c.role}</span>
      </button>
    `).join('');

    characterGrid.addEventListener('click', (event) => {
      const card = event.target.closest('.char-card');
      if (!card) return;
      unlockAudio();
      selectCharacter(card.dataset.id, true);
    });

    characterGrid.addEventListener('keydown', (event) => {
      const order = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
      if (!order.includes(event.key)) return;
      const cards = [...characterGrid.querySelectorAll('.char-card')];
      const currentIndex = cards.indexOf(document.activeElement);
      if (currentIndex < 0) return;
      event.preventDefault();
      let step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' ? -3 : 3;
      if (cards.length === 6 && Math.abs(step) === 3) {
        step = step > 0 ? (currentIndex + 3) % 6 === currentIndex ? 1 : 3 : (currentIndex + 3) % 6 === currentIndex ? -1 : -3;
      }
      const next = cards[(currentIndex + step + cards.length) % cards.length];
      if (!next) return;
      selectCharacter(next.dataset.id, true);
      next.focus();
    });
  }

  function selectCharacter(id, withSound = false) {
    if (!CHARS_BY_ID[id]) return;
    selectedId = id;
    characterGrid.querySelectorAll('.char-card').forEach((card) => {
      const on = card.dataset.id === id;
      card.classList.toggle('selected', on);
      card.setAttribute('aria-checked', on ? 'true' : 'false');
      card.tabIndex = on ? 0 : -1;
    });
    chosenName.textContent = CHARS_BY_ID[id].name;
    try {
      localStorage.setItem('eraserShoveChar', id);
    } catch (err) { /* ignore */ }
    if (withSound) playSound('select');
  }

  function openHow() {
    howModal.classList.remove('hidden');
    howClose.focus({ preventScroll: true });
  }

  function closeHow() {
    if (howModal.classList.contains('hidden')) return;
    howModal.classList.add('hidden');
    if (screen === 'lobby' || screen === 'deskLobby' || state === 'roundEnd') howBtn.focus({ preventScroll: true });
  }

  // -------------------------------------------------------------------------
  // Inline messages (role="alert" regions)
  // -------------------------------------------------------------------------
  function setDeskMainMsg(text, kind = 'info') {
    deskMainMsg.textContent = text || '';
    deskMainMsg.hidden = !text;
    deskMainMsg.classList.toggle('is-error', kind === 'error');
    deskMainMsg.classList.toggle('is-info', kind !== 'error');
  }

  function clearDeskMainMsg() {
    setDeskMainMsg('', 'info');
  }

  function setDeskLobbyMsg(text, kind = 'info') {
    deskLobbyMsg.textContent = text || '';
    deskLobbyMsg.hidden = !text;
    deskLobbyMsg.classList.toggle('is-error', kind === 'error');
    deskLobbyMsg.classList.toggle('is-info', kind !== 'error');
  }

  function clearDeskLobbyMsg() {
    setDeskLobbyMsg('', 'info');
  }

  function setResultFeedback(text) {
    resultFeedback.textContent = text || '';
    resultFeedback.hidden = !text;
  }

  // -------------------------------------------------------------------------
  // HUD helpers
  // -------------------------------------------------------------------------
  function resetHudCaches() {
    hudCache.time = '';
    hudCache.alive = '';
    hudCache.label = '';
    hudCache.value = '';
    hudCache.fill = '';
    hudCache.key = '';
    hudCache.mode = 'none';
    powerHudCache.any = null;
    powerHudCache.buff = null;
    powerHudCache.time = '';
    powerHudCache.turbo = null;
    powerHudCache.tape = null;
  }

  function hidePowerStripDom() {
    powerStrip.hidden = true;
    powerBuff.hidden = true;
    powerTurbo.hidden = true;
    powerTape.hidden = true;
    dashBtn.classList.remove('dual', 'ready');
  }

  function resetClientEffects() {
    fallers = [];
    particles = [];
    floatTexts = [];
    shake = 0;
    lastCount = 3;
    resetHudCaches();
    hidePowerStripDom();
    clearFeed();
    hideResult();
    countdownEl.classList.add('hidden');
  }

  function getLocalPlayer(snap) {
    const s = snap || view;
    return s && s.players ? s.players.find((p) => p.id === humanId) || null : null;
  }

  function buildRoster() {
    roster.innerHTML = CHARACTERS.map((c) => {
      const you = c.id === humanId;
      return `
      <div class="roster-chip${you ? ' you' : ''}" data-id="${c.id}" style="--c:${c.color}">
        <div class="roster-avatar"><img src="${c.sprite}" alt=""></div>
        <div class="roster-meta">
          <span class="roster-name">${c.name}${you ? '<span class="roster-you">YOU</span>' : ''}</span>
          <span class="roster-role">${c.role}</span>
        </div>
        <span class="roster-ko" data-v="0"><span class="star">★</span> 0</span>
      </div>`;
    }).join('');
    rosterChips = {};
    roster.querySelectorAll('.roster-chip').forEach((chip) => {
      rosterChips[chip.dataset.id] = { chip, ko: chip.querySelector('.roster-ko') };
    });
  }

  function syncRoster(snap) {
    if (!snap || !snap.players) return;
    for (const p of snap.players) {
      const r = rosterChips[p.id];
      if (!r) continue;
      r.chip.classList.toggle('out', !p.alive);
      const v = String(p.kos);
      if (r.ko.dataset.v !== v) {
        r.ko.dataset.v = v;
        r.ko.innerHTML = `<span class="star">★</span> ${p.kos}`;
      }
    }
  }

  function updateHud(force = false) {
    if (!view || screen !== 'game') return;
    const timeStr = formatTime(view.matchTime);
    if (force || hudCache.time !== timeStr) {
      hudCache.time = timeStr;
      timeValue.textContent = timeStr;
    }

    const aliveStr = String(view.alive);
    if (force || hudCache.alive !== aliveStr) {
      hudCache.alive = aliveStr;
      aliveValue.textContent = aliveStr;
    }

    const d = view.desk;
    let hudMode = 'none';
    let label = 'Desk holds';
    let value = '';
    let fill = 0;

    if (d.shrinking) {
      hudMode = 'danger';
      label = 'Desk shrinking';
      value = 'Now';
      fill = 1;
    } else if (d.nextShrinkAt != null) {
      const idx = d.shrinkIndex;
      const remaining = Math.max(0, d.nextShrinkAt - view.matchTime);
      const prev = idx === 0 ? 0 : (SHRINK_TIMES[idx - 1] == null ? 0 : SHRINK_TIMES[idx - 1]);
      const interval = Math.max(0.001, d.nextShrinkAt - prev);
      fill = clamp(remaining / interval, 0, 1);
      if (remaining <= SHRINK_WARN) {
        hudMode = 'warning';
        label = 'Shrink in';
        value = remaining > 0.05 ? `${Math.ceil(remaining)}s` : 'Now';
      } else {
        label = 'Desk holds';
        value = `${Math.ceil(remaining)}s`;
      }
    } else {
      hudMode = 'danger';
      label = 'Sudden death';
      value = 'Now';
      fill = 1;
    }

    const key = `${hudMode}|${label}|${value}|${fill.toFixed(2)}`;
    if (force || hudCache.key !== key) {
      hudCache.key = key;
      hudCache.mode = hudMode;
      shrinkLabel.textContent = label;
      shrinkValue.textContent = value;
      shrinkFill.style.width = `${Math.round(fill * 100)}%`;
      shrinkBox.classList.toggle('warning', hudMode === 'warning');
      shrinkBox.classList.toggle('danger', hudMode === 'danger');
    }
  }

  function updateDashButton() {
    const h = getLocalPlayer();
    if (!h) return;
    const maxC = h.maxDashCharges || 1;
    const charges = h.dashCharges || 0;
    const ready = !!h.alive && charges > 0;
    const partial = h.dashCooldown > 0 ? clamp(1 - h.dashCooldown / DASH_COOLDOWN, 0, 1) : 0;
    let frac;
    if (maxC > 1) {
      frac = h.alive ? (Math.min(charges, maxC) + (charges < maxC ? partial : 0)) / maxC : 0;
    } else {
      frac = ready ? 1 : (h.alive ? partial : 0);
    }
    dashBtn.style.setProperty('--ready', String(clamp(frac, 0, 1)));
    dashBtn.classList.toggle('ready', ready);
    const dual = !!h.alive && maxC > 1;
    dashBtn.classList.toggle('dual', dual);
    if (dashPips) {
      const pips = dashPips.children;
      for (let i = 0; i < pips.length; i++) {
        const on = h.alive && i < charges;
        const charging = h.alive && !on && i === charges && h.dashCooldown > 0;
        pips[i].classList.toggle('on', on);
        pips[i].classList.toggle('charge', charging);
        if (charging) pips[i].style.setProperty('--p', String(partial));
        else pips[i].style.removeProperty('--p');
      }
    }
    const label = !h.alive ? 'Dash' : (dual ? `Dash, ${Math.min(charges, maxC)} of ${maxC} charges ready` : 'Dash');
    if (dashBtn.getAttribute('aria-label') !== label) dashBtn.setAttribute('aria-label', label);
  }

  function updatePowerHud(force = false) {
    const p = getLocalPlayer();
    const inRound = screen === 'game' && (state === 'playing' || state === 'countdown' || state === 'finishing');
    const alive = !!(p && p.alive && inRound);
    const buff = alive && p.buff ? p.buff : null;
    const turbo = alive && p.turbo > 0;
    const tape = alive && p.tape > 0;
    const any = !!(buff || turbo || tape);

    if (force || powerHudCache.any !== any) {
      powerHudCache.any = any;
      powerStrip.hidden = !any;
    }
    if (force || powerHudCache.buff !== buff) {
      powerHudCache.buff = buff;
      powerBuff.hidden = !buff;
      powerBuff.dataset.type = buff || '';
      if (buff) {
        powerBuffName.textContent = POWERUPS[buff].name;
        powerBuffIcon.innerHTML = POWER_ICON_SVG[buff] || '';
      }
    }
    if (buff) {
      const timeStr = `${Math.max(0, p.buffTime).toFixed(1)}s`;
      if (force || powerHudCache.time !== timeStr) {
        powerHudCache.time = timeStr;
        powerBuffTime.textContent = timeStr;
        const dur = buffDuration(buff) || 1;
        powerBuffFill.style.width = `${Math.round(clamp(p.buffTime / dur, 0, 1) * 100)}%`;
        powerBuff.setAttribute('aria-label', `${POWERUPS[buff].name}, ${Math.max(0, p.buffTime).toFixed(1)} seconds left`);
      }
    } else if (force) {
      powerBuff.removeAttribute('aria-label');
    }
    if (force || powerHudCache.turbo !== turbo) {
      powerHudCache.turbo = turbo;
      powerTurbo.hidden = !turbo;
      if (turbo) powerTurbo.setAttribute('aria-label', 'Turbo Tip charge ready: your next dash is boosted');
    }
    if (force || powerHudCache.tape !== tape) {
      powerHudCache.tape = tape;
      powerTape.hidden = !tape;
      if (tape) powerTape.setAttribute('aria-label', 'Correction Tape charge ready: saves your next fall');
    }
  }

  function buffDuration(type) {
    if (type === 'spring') return Sim.SPRING_DURATION;
    if (type === 'rubber') return Sim.RUBBER_DURATION;
    if (type === 'glue') return Sim.GLUE_DURATION;
    return 0;
  }

  // -------------------------------------------------------------------------
  // Kill feed
  // -------------------------------------------------------------------------
  function addFeedMessage(victim, attacker, customText = null, customColor = '#ccff00', forceYou = false) {
    if (screen === 'lobby') return;
    const el = document.createElement('div');
    el.className = `feed-item${forceYou ? ' you' : ''}`;
    el.style.setProperty('--c', customColor || '#ccff00');
    el.textContent = customText || '';
    killFeed.appendChild(el);
    while (killFeed.children.length > 4) killFeed.removeChild(killFeed.firstElementChild);

    const fadeTimer = window.setTimeout(() => {
      el.classList.add('fade');
      const removeTimer = window.setTimeout(() => el.remove(), 450);
      feedTimers.push(removeTimer);
    }, 3800);
    feedTimers.push(fadeTimer);
  }

  function clearFeed() {
    while (feedTimers.length) window.clearTimeout(feedTimers.pop());
    killFeed.innerHTML = '';
  }

  // -------------------------------------------------------------------------
  // Effects (client-only: particles, fallers, float texts, shake)
  // -------------------------------------------------------------------------
  function spawnImpact(x, y, color, count = 6, big = false) {
    const palette = [color, '#fff7dc', color, '#ffd84a'];
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU);
      const speed = rand(60, big ? 330 : 220);
      const life = rand(0.3, 0.62);
      particles.push({
        x, y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - (big ? 40 : 0),
        g: 180, drag: 2.4, life: 0, max: life,
        size: rand(2.6, big ? 6.4 : 5),
        color: palette[i % palette.length],
        shape: i % 2 === 0 ? 'star' : 'circle',
        rot: rand(0, TAU), rotV: rand(-8, 8), alpha: 1
      });
    }
  }

  function spawnDashDustEvent(ev) {
    const rad = ev.radius || R;
    const sc = ev.scale || 1;
    const x = ev.x - ev.ux * (rad + 4) + rand(-14, 14);
    const y = ev.y + 10 - ev.uy * (rad + 4) + rand(-10, 10);
    particles.push({
      x, y,
      vx: -ev.ux * rand(30, 70) + rand(-28, 28),
      vy: -ev.uy * rand(30, 70) + rand(-28, 28),
      g: 0, drag: 2.2, life: 0, max: rand(0.26, 0.48),
      size: rand(4, 8) * sc,
      color: ev.color || '#fff7dc',
      shape: 'circle', rot: 0, rotV: 0, alpha: 0.72
    });
  }

  function spawnConfettiCanvas(count) {
    const colors = ['#ccff00', '#19e3ff', '#ff8a1f', '#ff5ca8', '#9b6cff', '#ffe14a', '#fff7dc'];
    for (let i = 0; i < count; i++) {
      particles.push({
        x: rand(0, W), y: rand(-300, -20),
        vx: rand(-80, 80), vy: rand(120, 250),
        g: 70, drag: 0.45, life: 0, max: rand(2.4, 3.8),
        size: rand(6, 11),
        color: colors[i % colors.length],
        shape: 'confetti', rot: rand(0, TAU), rotV: rand(-11, 11), alpha: 1, noFade: true
      });
    }
  }

  function updateEffects(dt) {
    for (let i = fallers.length - 1; i >= 0; i--) {
      const f = fallers[i];
      f.t += dt;
      if (f.t >= f.dur) {
        fallers.splice(i, 1);
        continue;
      }
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.vy += 360 * dt;
      f.vx *= Math.exp(-0.5 * dt);
      f.rot += f.rotV * dt;
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.max) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += (p.g || 0) * dt;
      const drag = Math.exp(-(p.drag || 0) * dt);
      p.vx *= drag;
      p.vy *= drag;
      p.rot += (p.rotV || 0) * dt;
    }

    for (let i = floatTexts.length - 1; i >= 0; i--) {
      const t = floatTexts[i];
      t.life += dt;
      if (t.life >= t.max) floatTexts.splice(i, 1);
    }

    shake *= Math.exp(-8.5 * dt);
    if (shake < 0.05) shake = 0;
  }

  // -------------------------------------------------------------------------
  // Simulation events => audio, feed, particles, float texts (one-shot)
  // -------------------------------------------------------------------------
  function processEvents(events, snap) {
    if (!events || !events.length) return;
    const players = snap && snap.players ? snap.players : [];
    const findP = (id) => players.find((p) => p.id === id) || null;

    for (const ev of events) {
      if (!ev || !ev.type) continue;
      switch (ev.type) {
        case 'count':
          lastCount = ev.n;
          setCountdownText(String(ev.n), false);
          playSound('beep');
          break;
        case 'go':
          setCountdownText('GO!', true);
          countdownEl.classList.remove('hidden');
          playSound('go');
          document.body.classList.add('playing');
          break;
        case 'dash':
          playSound('dash');
          break;
        case 'dust':
          spawnDashDustEvent(ev);
          break;
        case 'glue':
          playSound('glue');
          break;
        case 'pickup': {
          const info = POWERUPS[ev.pickupType];
          if (!info) break;
          const p = findP(ev.playerId);
          playSound('pickup');
          if (p) {
            floatTexts.push({
              x: clamp(p.x, 96, W - 96), y: Math.max(44, p.y - 78),
              text: info.short, color: info.color, life: 0, max: 1.0
            });
          }
          if (ev.playerId === humanId) {
            addFeedMessage(null, null, `You picked up ${info.name} — ${info.blurb}`, info.color, true);
          } else if (p) {
            addFeedMessage(null, null, `${p.name} grabbed ${info.name}.`, info.color, false);
          }
          break;
        }
        case 'expire': {
          const info = POWERUPS[ev.buff];
          if (!info) break;
          if (ev.playerId === humanId) {
            playSound('expire');
            addFeedMessage(null, null, `${info.name} wore off.`, info.color, true);
          }
          break;
        }
        case 'tape': {
          const p = findP(ev.playerId);
          playSound('tape');
          spawnImpact(ev.x, ev.y, '#f4f1ff', 8, false);
          floatTexts.push({
            x: clamp(ev.x, 96, W - 96), y: Math.max(46, ev.y - 72),
            text: 'SAVED!', color: POWERUPS.tape.color, life: 0, max: 1.0
          });
          if (ev.playerId === humanId) {
            addFeedMessage(null, null, 'Your Correction Tape snapped you back from the edge!', POWERUPS.tape.color, true);
          } else if (p) {
            addFeedMessage(null, null, `${p.name}’s Correction Tape snapped them back from the edge.`, POWERUPS.tape.color, false);
          }
          break;
        }
        case 'bump': {
          if (ev.strength > 65) {
            spawnImpact(ev.x, ev.y, ev.color || '#fff7dc', Math.min(10, 3 + Math.floor(ev.strength / 170)), !!ev.big);
            shake = Math.max(shake, Math.min(10, 2 + (ev.power || ev.strength) / 200));
          }
          if (ev.sound) playSound('bump');
          break;
        }
        case 'warn':
          playSound('warn');
          break;
        case 'shrink':
          playSound('shrink');
          shake = Math.max(shake, 7);
          break;
        case 'eliminate': {
          const victim = findP(ev.playerId);
          const attacker = ev.byId ? findP(ev.byId) : null;
          const x = ev.x, y = ev.y;
          const deskHw = snap && snap.desk ? Math.max(1, snap.desk.hw) : START_HW;
          const deskHh = snap && snap.desk ? Math.max(1, snap.desk.hh) : START_HH;
          const ox0 = (x - CX) / deskHw;
          const oy0 = (y - CY) / deskHh;
          const ol = Math.hypot(ox0, oy0) || 1;
          const ox = ox0 / ol;
          const oy = oy0 / ol;
          fallers.push({
            p: victim || { id: ev.playerId, name: ev.name, color: ev.color || '#fff7dc', dark: '#333', light: '#fff', seed: 0, buff: null, scale: 1, radius: R, angle: 0, win: false },
            x, y,
            vx: (victim ? victim.vx : 0) * 0.55 + ox * 230 + rand(-45, 45),
            vy: (victim ? victim.vy : 0) * 0.55 + oy * 230 + rand(-45, 45),
            t: 0, dur: 0.95, rot: 0,
            rotV: (Math.random() < 0.5 ? -1 : 1) * rand(4.5, 8.5),
            baseAngle: victim ? victim.angle : 0
          });
          spawnImpact(x, y, ev.color || '#fff7dc', 12, true);
          floatTexts.push({
            x: clamp(x, 76, W - 76), y: Math.max(46, y - 68),
            text: attacker ? 'KO!' : 'ERASED!', color: ev.color || '#fff7dc', life: 0, max: 0.95
          });

          const victimIsYou = ev.playerId === humanId;
          const attackerIsYou = !!attacker && attacker.id === humanId;
          const victimLabel = victimIsYou ? '<b style="--fc:#ccff00">YOU</b>' : `<b style="--fc:${ev.color}">${ev.name}</b>`;
          if (attacker) {
            const attackerLabel = attackerIsYou ? '<b style="--fc:#ccff00">You</b>' : `<b style="--fc:${attacker.color}">${attacker.name}</b>`;
            addFeedMessage(ev.playerId, ev.byId, `${attackerLabel} shoved ${victimLabel} off the desk.`, attacker.color, victimIsYou);
          } else {
            addFeedMessage(ev.playerId, null, `${victimLabel} slipped off the shrinking desk.`, ev.color, victimIsYou);
          }
          if (victimIsYou) addFeedMessage(null, null, 'You’re out. The desk keeps shrinking — cheer for chaos.', '#ccff00', true);
          shake = Math.max(shake, 9);
          playSound('fall');
          break;
        }
        case 'finish': {
          floatTexts.push({
            x: clamp(ev.x, 96, W - 96), y: Math.max(54, ev.y - 94),
            text: 'WINNER!', color: ev.color, life: 0, max: 1.5
          });
          if (!REDUCED) spawnConfettiCanvas(64);
          shake = Math.max(shake, 7);
          playSound('win');
          break;
        }
        default:
          break;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Canvas sizing
  // -------------------------------------------------------------------------
  function setupCanvas() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(W * DPR);
    const h = Math.round(H * DPR);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  function fitStage() {
    const rect = stageWrap.getBoundingClientRect();
    const availW = rect.width;
    const availH = rect.height;
    if (availW < 10 || availH < 10) return;
    const width = Math.min(availW, availH * ASPECT);
    const height = width / ASPECT;
    stage.style.width = `${Math.max(1, Math.floor(width))}px`;
    stage.style.height = `${Math.max(1, Math.floor(height))}px`;
  }

  // -------------------------------------------------------------------------
  // Drawing (renders `view`, the current snapshot)
  // -------------------------------------------------------------------------
  function drawStarPath(x, y, outer, inner, points) {
    starPath(ctx, x, y, outer, inner, points);
  }

  function drawChalkDoodle(d) {
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.rot || 0);
    ctx.strokeStyle = 'rgba(248, 242, 221, 0.13)';
    ctx.fillStyle = 'rgba(248, 242, 221, 0.09)';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (d.type === 'star') {
      drawStarPath(0, 0, d.r, d.r * 0.44, 4);
      ctx.stroke();
    } else if (d.type === 'text') {
      ctx.font = `400 ${d.size}px "Bowlby One", "Arial Black", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeText(d.text, 0, 0);
    } else if (d.type === 'plane') {
      const s = d.s || 30;
      ctx.beginPath();
      ctx.moveTo(-s, 0);
      ctx.lineTo(s, -s * 0.45);
      ctx.lineTo(s * 0.25, s * 0.5);
      ctx.lineTo(0, s * 0.12);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-s, 0);
      ctx.lineTo(0, s * 0.12);
      ctx.lineTo(s * 0.25, s * 0.5);
      ctx.stroke();
    } else if (d.type === 'bolt') {
      const s = d.s || 26;
      ctx.beginPath();
      ctx.moveTo(s * 0.2, -s);
      ctx.lineTo(-s * 0.45, s * 0.08);
      ctx.lineTo(-s * 0.02, s * 0.08);
      ctx.lineTo(-s * 0.22, s);
      ctx.lineTo(s * 0.5, -s * 0.16);
      ctx.lineTo(s * 0.06, -s * 0.16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (d.type === 'squiggle') {
      ctx.beginPath();
      ctx.moveTo(-30, 0);
      ctx.bezierCurveTo(-15, -12, -5, 12, 8, 0);
      ctx.bezierCurveTo(20, -12, 26, 8, 34, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  const DOODLES = [
    { type: 'text', text: 'E = mc²', x: 126, y: 44, size: 25, rot: -0.04 },
    { type: 'star', x: 878, y: 44, r: 17, rot: 0.2 },
    { type: 'text', text: 'QUIZ ON FRIDAY', x: 38, y: 330, size: 17, rot: -Math.PI / 2 },
    { type: 'plane', x: 940, y: 330, s: 34, rot: 0.15 },
    { type: 'text', text: 'NO RUNNING', x: 152, y: 608, size: 21, rot: 0.02 },
    { type: 'star', x: 898, y: 604, r: 14, rot: 0.1 },
    { type: 'squiggle', x: 800, y: 606, rot: 0.03 },
    { type: 'bolt', x: 84, y: 572, s: 20, rot: -0.2 }
  ];

  function drawBackdrop() {
    const g = ctx.createRadialGradient(CX, CY - 30, 60, CX, CY, 720);
    g.addColorStop(0, '#17362f');
    g.addColorStop(0.55, '#0e231f');
    g.addColorStop(1, '#081310');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.strokeStyle = 'rgba(248, 242, 221, 0.035)';
    ctx.lineWidth = 1;
    for (let y = 36; y < H; y += 44) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    for (let x = 50; x < W; x += 50) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    ctx.restore();

    for (const d of DOODLES) drawChalkDoodle(d);

    const v = ctx.createRadialGradient(CX, CY, Math.min(W, H) * 0.35, CX, CY, Math.max(W, H) * 0.72);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.4)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  }

  function drawDeskSticker(nx, ny, inner, type, text, scale = 1) {
    const x = CX + nx * inner.x;
    const y = CY + ny * inner.y;
    const base = Math.min(inner.w, inner.h);
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(94, 55, 24, 0.10)';
    ctx.strokeStyle = 'rgba(94, 55, 24, 0.13)';
    ctx.lineWidth = clamp(base * 0.02, 2, 5);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (type === 'text') {
      ctx.font = `400 ${Math.max(10, base * 0.105 * scale)}px "Bowlby One", "Arial Black", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.rotate(-0.025);
      ctx.strokeText(text, 0, 0);
    } else if (type === 'star') {
      drawStarPath(0, 0, base * 0.09 * scale, base * 0.038 * scale, 4);
      ctx.stroke();
    } else if (type === 'bolt') {
      const s = base * 0.11 * scale;
      ctx.beginPath();
      ctx.moveTo(s * 0.2, -s);
      ctx.lineTo(-s * 0.45, s * 0.08);
      ctx.lineTo(-s * 0.02, s * 0.08);
      ctx.lineTo(-s * 0.22, s);
      ctx.lineTo(s * 0.5, -s * 0.16);
      ctx.lineTo(s * 0.06, -s * 0.16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function getShrinkPreview() {
    if (!view || !view.desk) return null;
    const d = view.desk;
    if (d.shrinking) return { hw: d.toHw, hh: d.toHh, mode: 'active' };
    if (d.nextShrinkAt != null && d.nextShrinkAt - view.matchTime <= SHRINK_WARN) {
      return { hw: d.nextHw, hh: d.nextHh, mode: 'warn' };
    }
    return null;
  }

  function drawDesk() {
    const hw = view.desk.hw;
    const hh = view.desk.hh;
    const minSide = Math.min(hw, hh);
    const radius = clamp(minSide * 0.14, 8, 34);
    const frame = clamp(minSide * 0.13, 6, 13);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 34;
    ctx.shadowOffsetY = 16;
    ctx.fillStyle = '#3a2210';
    roundRectPath(ctx, CX - hw, CY - hh, hw * 2, hh * 2, radius);
    ctx.fill();
    ctx.restore();

    const fg = ctx.createLinearGradient(0, CY - hh, 0, CY + hh);
    fg.addColorStop(0, '#bd7a41');
    fg.addColorStop(0.45, '#9f602f');
    fg.addColorStop(1, '#7c4721');
    ctx.fillStyle = fg;
    roundRectPath(ctx, CX - hw, CY - hh, hw * 2, hh * 2, radius);
    ctx.fill();
    ctx.strokeStyle = 'rgba(50, 26, 9, 0.7)';
    ctx.lineWidth = 3;
    roundRectPath(ctx, CX - hw, CY - hh, hw * 2, hh * 2, radius);
    ctx.stroke();

    const ix = CX - hw + frame;
    const iy = CY - hh + frame;
    const iw = Math.max(2, (hw - frame) * 2);
    const ih = Math.max(2, (hh - frame) * 2);
    const ir = Math.max(3, radius - frame * 0.55);

    ctx.save();
    roundRectPath(ctx, ix, iy, iw, ih, ir);
    ctx.clip();

    const tg = ctx.createLinearGradient(0, iy, 0, iy + ih);
    tg.addColorStop(0, '#f8e0b0');
    tg.addColorStop(0.52, '#efcd92');
    tg.addColorStop(1, '#e4b873');
    ctx.fillStyle = tg;
    ctx.fillRect(ix, iy, iw, ih);

    const sheen = ctx.createRadialGradient(CX - iw * 0.14, CY - ih * 0.2, 8, CX, CY, Math.max(iw, ih) * 0.68);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
    sheen.addColorStop(0.6, 'rgba(255, 255, 255, 0.04)');
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(ix, iy, iw, ih);

    ctx.save();
    ctx.strokeStyle = 'rgba(120, 74, 34, 0.11)';
    ctx.lineWidth = clamp(minSide * 0.012, 1.5, 3.2);
    ctx.lineCap = 'round';
    for (let k = 0; k < 6; k++) {
      const yy = iy + ih * (0.12 + k * 0.155);
      const wob = ih * 0.035 * (k % 2 === 0 ? 1 : -1);
      ctx.beginPath();
      ctx.moveTo(ix - 10, yy);
      ctx.bezierCurveTo(ix + iw * 0.28, yy + wob, ix + iw * 0.58, yy - wob, ix + iw + 10, yy + wob * 0.4);
      ctx.stroke();
    }
    ctx.restore();

    const inner = { w: iw, h: ih };
    const scale = clamp(minSide / 252, 0.35, 1);
    drawDeskSticker(0, -0.68, inner, 'text', 'RUB OUT!', scale);
    drawDeskSticker(-0.62, -0.52, inner, 'star', null, 0.9 * scale);
    drawDeskSticker(0.62, -0.56, inner, 'bolt', null, 0.85 * scale);
    drawDeskSticker(-0.43, 0.7, inner, 'text', 'x + y = ?', scale);
    drawDeskSticker(0.44, 0.69, inner, 'text', 'FINAL BELL', scale);
    drawDeskSticker(0.78, 0.34, inner, 'star', null, 0.65 * scale);

    ctx.save();
    ctx.strokeStyle = 'rgba(94, 55, 24, 0.09)';
    ctx.lineWidth = clamp(minSide * 0.018, 2, 5);
    ctx.beginPath();
    ctx.arc(CX, CY, Math.min(hw, hh) * 0.37, 0, TAU);
    ctx.stroke();
    ctx.restore();

    const shadowGrad = ctx.createLinearGradient(0, iy, 0, iy + Math.min(26, ih * 0.15));
    shadowGrad.addColorStop(0, 'rgba(74, 41, 15, 0.18)');
    shadowGrad.addColorStop(1, 'rgba(74, 41, 15, 0)');
    ctx.fillStyle = shadowGrad;
    ctx.fillRect(ix, iy, iw, Math.min(26, ih * 0.15));

    ctx.restore();

    ctx.strokeStyle = 'rgba(88, 50, 21, 0.62)';
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, ix, iy, iw, ih, ir);
    ctx.stroke();

    if (hw > 190) {
      ctx.save();
      ctx.font = `700 ${Math.max(8.5, Math.min(10, frame * 0.74))}px "DM Sans", "Trebuchet MS", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255, 239, 210, 0.55)';
      ctx.fillText('SCHOOL PROPERTY  ·  DESK 06  ·  FINAL BELL', CX, CY + hh - frame * 0.5 + 0.5);
      ctx.restore();
    }

    const preview = getShrinkPreview();
    if (preview) {
      const phw = Math.max(4, preview.hw);
      const phh = Math.max(4, preview.hh);
      const pr = clamp(Math.min(phw, phh) * 0.14, 6, 30);
      const pulse = 0.5 + 0.5 * Math.sin(view.time * 9);
      ctx.save();
      ctx.fillStyle = preview.mode === 'active' ? 'rgba(255, 107, 87, 0.055)' : 'rgba(255, 138, 31, 0.05)';
      roundRectPath(ctx, CX - phw, CY - phh, phw * 2, phh * 2, pr);
      ctx.fill();
      ctx.setLineDash([14, 10]);
      ctx.lineDashOffset = REDUCED ? 0 : -view.time * 34;
      ctx.lineWidth = clamp(Math.min(phw, phh) * 0.02, 3, 5);
      ctx.strokeStyle = preview.mode === 'active'
        ? `rgba(255, 107, 87, ${(0.6 + 0.35 * pulse).toFixed(3)})`
        : `rgba(255, 138, 31, ${(0.48 + 0.42 * pulse).toFixed(3)})`;
      roundRectPath(ctx, CX - phw, CY - phh, phw * 2, phh * 2, pr);
      ctx.stroke();
      ctx.setLineDash([]);

      if (phh > 50) {
        const fs = clamp(phw * 0.045, 10, 15);
        const text = preview.mode === 'active' ? 'SHRINKING NOW' : 'SAFE ZONE';
        const ty = CY - phh + (phh > 140 ? 26 : 17);
        ctx.font = `400 ${fs}px "Bowlby One", "Arial Black", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(248, 242, 221, 0.92)';
        ctx.strokeText(text, CX, ty);
        ctx.fillStyle = preview.mode === 'active' ? 'rgba(190, 46, 28, 0.95)' : 'rgba(138, 67, 5, 0.95)';
        ctx.fillText(text, CX, ty);
      }
      ctx.restore();
    }
  }

  function paintEraser(p, heavy = false) {
    ctx.save();
    ctx.fillStyle = p.dark;
    roundRectPath(ctx, -33, -23 + 7, 66, 46, 14);
    ctx.fill();

    const g = ctx.createLinearGradient(0, -24, 0, 23);
    g.addColorStop(0, p.light);
    g.addColorStop(0.5, p.color);
    g.addColorStop(1, p.color);
    ctx.fillStyle = g;
    roundRectPath(ctx, -33, -23, 66, 46, 14);
    ctx.fill();

    ctx.save();
    roundRectPath(ctx, -33, -23, 66, 46, 14);
    ctx.clip();
    ctx.fillStyle = 'rgba(255, 250, 235, 0.95)';
    ctx.fillRect(-12, -24, 26, 49);
    ctx.fillStyle = p.dark;
    ctx.fillRect(-2.5, -24, 5, 49);
    ctx.fillStyle = 'rgba(11, 13, 12, 0.1)';
    ctx.fillRect(11, -24, 3, 49);
    ctx.fillStyle = 'rgba(11, 13, 12, 0.06)';
    ctx.fillRect(-12, -24, 3, 49);
    ctx.restore();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.lineWidth = heavy ? 2.6 : 2;
    roundRectPath(ctx, -31.5, -21.5, 63, 43, 13);
    ctx.stroke();
    ctx.strokeStyle = heavy ? 'rgba(11, 13, 12, 0.72)' : 'rgba(11, 13, 12, 0.4)';
    ctx.lineWidth = heavy ? 3.6 : 2;
    roundRectPath(ctx, -33, -23, 66, 46, 14);
    ctx.stroke();
    if (heavy) {
      ctx.strokeStyle = 'rgba(255, 236, 244, 0.55)';
      ctx.lineWidth = 1.8;
      roundRectPath(ctx, -27.5, -17.5, 55, 35, 9);
      ctx.stroke();
    }
    ctx.restore();
  }

  function paintInk(p, x, y, bob, height) {
    const img = p.id ? spriteImages[p.id] : null;
    if (img && img.complete && img.naturalWidth > 0) {
      const cw = height * (img.naturalWidth / img.naturalHeight);
      ctx.drawImage(img, x - cw / 2, y - height + bob, cw, height);
      return;
    }
    const headR = height * 0.25;
    const hy = y - height + headR + bob + height * 0.02;
    ctx.save();
    ctx.fillStyle = '#0b0d0c';
    ctx.beginPath();
    ctx.arc(x, hy, headR, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#fffdf0';
    ctx.beginPath();
    ctx.ellipse(x - headR * 0.34, hy, headR * 0.2, headR * 0.32, 0, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x + headR * 0.34, hy, headR * 0.2, headR * 0.32, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = p.color;
    roundRectPath(ctx, x - headR * 0.74, hy + headR * 0.72, headR * 1.48, height * 0.34, headR * 0.3);
    ctx.fill();
    ctx.strokeStyle = '#0b0d0c';
    ctx.lineWidth = Math.max(3, height * 0.06);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - headR * 0.34, hy + headR * 0.72 + height * 0.34);
    ctx.lineTo(x - headR * 0.34, y);
    ctx.moveTo(x + headR * 0.34, hy + headR * 0.72 + height * 0.34);
    ctx.lineTo(x + headR * 0.34, y);
    ctx.stroke();
    ctx.restore();
  }

  function drawDashRing(p) {
    const maxC = p.maxDashCharges || 1;
    const sc = p.scale || 1;
    const t = view.time;
    ctx.save();
    ctx.translate(p.x, p.y + 10);
    ctx.lineCap = 'round';
    if (maxC > 1) {
      const avail = p.dashCharges || 0;
      const partial = p.dashCooldown > 0 ? clamp(1 - p.dashCooldown / DASH_COOLDOWN, 0, 1) : 0;
      for (let i = 0; i < 2; i++) {
        const rad = (i === 0 ? 40 : 47.5) * sc;
        ctx.lineWidth = (i === 0 ? 4.2 : 3.4) * sc;
        ctx.strokeStyle = 'rgba(11, 13, 12, 0.22)';
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, TAU);
        ctx.stroke();
        const frac = i < avail ? 1 : (i === avail ? partial : 0);
        if (frac > 0.01) {
          const ready = i < avail;
          ctx.strokeStyle = ready ? (i === 0 ? p.color : '#8fe9ff') : '#fff7dc';
          ctx.globalAlpha = ready ? 0.96 : 0.8;
          ctx.beginPath();
          ctx.arc(0, 0, rad, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
          ctx.stroke();
        }
      }
    } else {
      const ready = (p.dashCharges || 0) > 0;
      const frac = ready ? 1 : clamp(1 - p.dashCooldown / DASH_COOLDOWN, 0, 1);
      const rad = 40 * sc;
      ctx.lineWidth = 5 * sc;
      ctx.strokeStyle = 'rgba(11, 13, 12, 0.22)';
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, TAU);
      ctx.stroke();
      if (frac > 0.01) {
        ctx.lineWidth = (ready ? 4.2 + (REDUCED ? 0 : Math.sin(t * 5 + p.seed) * 0.7) : 4.2) * sc;
        ctx.strokeStyle = ready ? p.color : '#fff7dc';
        ctx.globalAlpha = ready ? 0.96 : 0.8;
        ctx.beginPath();
        ctx.arc(0, 0, rad, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawYouTag(x, y) {
    const w = 42;
    const h = 21;
    const tagY = Math.max(16, y - 24);
    ctx.save();
    ctx.font = '800 11px "DM Sans", "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    ctx.fillStyle = '#f8f2dd';
    ctx.strokeStyle = '#0b0d0c';
    ctx.lineWidth = 2.2;
    roundRectPath(ctx, x - w / 2, tagY - h / 2, w, h, 8);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x - 6, tagY + h / 2 - 1);
    ctx.lineTo(x, tagY + h / 2 + 7);
    ctx.lineTo(x + 6, tagY + h / 2 - 1);
    ctx.closePath();
    ctx.fillStyle = '#f8f2dd';
    ctx.fill();
    ctx.strokeStyle = '#0b0d0c';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x - 6, tagY + h / 2);
    ctx.lineTo(x, tagY + h / 2 + 7);
    ctx.lineTo(x + 6, tagY + h / 2);
    ctx.stroke();

    ctx.fillStyle = '#0b0d0c';
    ctx.fillText('YOU', x, tagY + 0.5);
    ctx.restore();
  }

  function drawPlayer(p) {
    const speed = Math.hypot(p.vx, p.vy);
    const sc = p.scale || 1;
    const t = view.time;

    if (p.dashTime > 0 && speed > 40) {
      const ux = p.vx / speed;
      const uy = p.vy / speed;
      ctx.save();
      if (p.dashTurbo) {
        const g = ctx.createLinearGradient(p.x, p.y + 10, p.x - ux * 96, p.y + 10 - uy * 96);
        g.addColorStop(0, 'rgba(255, 214, 80, 0.85)');
        g.addColorStop(0.5, 'rgba(255, 150, 20, 0.45)');
        g.addColorStop(1, 'rgba(255, 150, 20, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(p.x - ux * 32, p.y + 10 - uy * 24, 54 * sc, 23 * sc, Math.atan2(uy, ux), 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 246, 200, 0.92)';
        ctx.lineCap = 'round';
        for (let i = 1; i <= 4; i++) {
          ctx.globalAlpha = 0.6 - i * 0.11;
          ctx.lineWidth = 3.6 - i * 0.5;
          ctx.beginPath();
          ctx.moveTo(p.x - ux * (i * 18 + 8), p.y + 10 - uy * (i * 14 + 6));
          ctx.lineTo(p.x - ux * (i * 18 + 32), p.y + 10 - uy * (i * 14 + 24));
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = p.color;
        for (let i = 1; i <= 3; i++) {
          ctx.globalAlpha = 0.16 - i * 0.035;
          ctx.beginPath();
          ctx.ellipse(p.x - ux * i * 17, p.y + 10 - uy * i * 10, (31 - i * 4) * sc, (18 - i * 2.5) * sc, 0, 0, TAU);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    if (p.buff === 'rubber') {
      ctx.save();
      const pulse = REDUCED ? 0 : Math.sin(t * 4.5 + p.seed) * 2.2;
      const ag = ctx.createRadialGradient(p.x, p.y + 10, 12, p.x, p.y + 10, 58 + pulse);
      ag.addColorStop(0, 'rgba(255, 110, 165, 0.36)');
      ag.addColorStop(0.7, 'rgba(255, 79, 143, 0.18)');
      ag.addColorStop(1, 'rgba(255, 79, 143, 0)');
      ctx.fillStyle = ag;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 10, 56 + pulse, 48 + pulse, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    if (p.buff === 'glue') {
      ctx.save();
      ctx.fillStyle = 'rgba(140, 225, 95, 0.26)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 24, 42 * sc, 16 * sc, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(210, 255, 170, 0.5)';
      ctx.beginPath();
      ctx.ellipse(p.x - 10, p.y + 20, 11, 3.5, -0.2, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.fillStyle = 'rgba(20, 10, 4, 0.24)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 20, 37 * sc, 14 * sc, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    drawDashRing(p);

    if (p.tape > 0) {
      ctx.save();
      ctx.translate(p.x, p.y + 10);
      ctx.strokeStyle = 'rgba(154, 163, 255, 0.95)';
      ctx.lineWidth = 3.2;
      ctx.setLineDash([9, 6]);
      ctx.lineDashOffset = REDUCED ? 0 : -t * 26;
      ctx.beginPath();
      ctx.arc(0, 0, 44 * sc, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, 47.5 * sc, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    if (p.glueSlow > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(120, 205, 80, 0.32)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 27, 34 * sc, 11, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(225, 255, 195, 0.7)';
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(p.x - 16 + i * 15, p.y + 24 + (i % 2) * 4, 2.4, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.translate(p.x, p.y + 10);
    ctx.rotate(p.angle);
    ctx.scale(sc, sc);
    paintEraser(p, p.buff === 'rubber');
    if (p.turbo > 0) {
      ctx.save();
      ctx.shadowColor = '#ffb300';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#ffe37a';
      ctx.strokeStyle = '#3a2200';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(2, -26);
      ctx.lineTo(-7, -38);
      ctx.lineTo(-1, -38);
      ctx.lineTo(-4, -46);
      ctx.lineTo(8, -32);
      ctx.lineTo(2, -32);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    const bob = Math.sin(t * 3.2 + p.seed) * (REDUCED ? 0.6 : 1.2) + (p.win ? Math.abs(Math.sin(t * 7.5)) * 7 : 0);
    const lean = clamp(p.vx / 1600, -0.16, 0.16) + (p.dashTime > 0 ? clamp(p.vx / 2400, -0.08, 0.08) : 0);
    ctx.save();
    ctx.translate(p.x, p.y + 11);
    ctx.rotate(lean);
    ctx.scale(sc, sc);
    paintInk(p, 0, 0, bob, 86);
    ctx.restore();

    if (p.id === humanId) drawYouTag(p.x, p.y + 11 - 86 * sc + bob - 7);

    if (p.tapeFlash > 0 || p.flash > 0) {
      ctx.save();
      const tapeHit = p.tapeFlash > 0;
      ctx.globalAlpha = tapeHit ? clamp(p.tapeFlash / 0.5, 0, 1) * 0.9 : clamp(p.flash / 0.18, 0, 1) * 0.65;
      ctx.strokeStyle = tapeHit ? '#cfd3ff' : '#fff7dc';
      ctx.lineWidth = tapeHit ? 4.5 : 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y + 8, 40 + (tapeHit ? (0.5 - p.tapeFlash) * 150 : (0.18 - p.flash) * 80), 0, TAU);
      ctx.stroke();
      if (tapeHit) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y + 8, 46 + (0.5 - p.tapeFlash) * 110, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawFaller(f) {
    const p = f.p;
    const u = clamp(f.t / f.dur, 0, 1);
    const alpha = 1 - u * u;
    const scale = (1 - 0.24 * u) * (p.scale || 1);
    const tumble = Math.sin(u * Math.PI * 2) * 0.5;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(f.x, f.y + 10);
    ctx.rotate(f.rot);
    ctx.scale(scale, scale);

    ctx.save();
    ctx.rotate(f.baseAngle);
    paintEraser(p, p.buff === 'rubber');
    ctx.restore();

    ctx.save();
    ctx.translate(0, 1);
    ctx.rotate(tumble);
    paintInk(p, 0, 0, 0, 86);
    ctx.restore();

    ctx.restore();
  }

  function drawParticles() {
    for (const p of particles) {
      const u = clamp(p.life / p.max, 0, 1);
      const alpha = p.noFade ? 1 : (1 - u) * (p.alpha == null ? 1 : p.alpha);
      if (alpha <= 0.01) continue;
      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot || 0);
      ctx.fillStyle = p.color;
      if (p.shape === 'star') {
        drawStarPath(0, 0, p.size * 1.85, p.size * 0.72, 4);
        ctx.fill();
      } else if (p.shape === 'rect' || p.shape === 'confetti') {
        const h = p.shape === 'confetti' ? p.size * 1.7 : p.size;
        roundRectPath(ctx, -p.size / 2, -h / 2, p.size, h, 1.5);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(0.5, p.size * (1 - u * 0.3)), 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawFloatTexts() {
    for (const t of floatTexts) {
      const u = clamp(t.life / t.max, 0, 1);
      const alpha = u < 0.12 ? u / 0.12 : u < 0.62 ? 1 : clamp(1 - (u - 0.62) / 0.38, 0, 1);
      const scale = 1 + Math.max(0, 0.28 * (1 - Math.min(1, u * 7)));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(t.x, t.y - t.life * 28);
      ctx.scale(scale, scale);
      ctx.font = '400 30px "Bowlby One", "Arial Black", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#0b0d0c';
      ctx.strokeText(t.text, 0, 0);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }
  }

  function drawPatches() {
    if (!view.patches || !view.patches.length) return;
    const t = view.time;
    const minSide = Math.min(view.desk.hw, view.desk.hh);
    const frame = clamp(minSide * 0.13, 6, 13);
    const radius = clamp(minSide * 0.14, 8, 34);
    const ix = CX - view.desk.hw + frame;
    const iy = CY - view.desk.hh + frame;
    const iw = Math.max(2, (view.desk.hw - frame) * 2);
    const ih = Math.max(2, (view.desk.hh - frame) * 2);
    const ir = Math.max(3, radius - frame * 0.55);

    ctx.save();
    roundRectPath(ctx, ix, iy, iw, ih, ir);
    ctx.clip();
    for (const g of view.patches) {
      const fadeIn = clamp(g.age / 0.12, 0, 1);
      const fadeOut = g.age > g.life - 1 ? clamp((g.life - g.age) / 1, 0, 1) : 1;
      const alpha = Math.min(fadeIn, fadeOut);
      if (alpha <= 0.01) continue;
      const Rr = g.radius || Sim.GLUE_PATCH_RADIUS;
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.globalAlpha = alpha;

      const og = ctx.createRadialGradient(0, 0, Rr * 0.15, 0, 0, Rr);
      og.addColorStop(0, 'rgba(206, 246, 138, 0.78)');
      og.addColorStop(0.68, 'rgba(128, 205, 86, 0.64)');
      og.addColorStop(1, 'rgba(70, 140, 50, 0.3)');
      ctx.fillStyle = og;
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) {
        const a = (i / 24) * TAU;
        const wob = 1 + Math.sin(a * 3 + g.seed) * 0.05 + Math.sin(a * 5 - g.seed * 2) * 0.035;
        const px = Math.cos(a) * Rr * wob;
        const py = Math.sin(a) * Rr * wob;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = 'rgba(38, 92, 30, 0.52)';
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(-Rr * 0.2, -Rr * 0.2, Rr * 0.5, Math.PI * 1.04, Math.PI * 1.5);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
      ctx.beginPath();
      ctx.ellipse(Rr * 0.22, Rr * 0.3, Rr * 0.28, Rr * 0.11, -0.5, 0, TAU);
      ctx.fill();

      for (let i = 0; i < 4; i++) {
        const drift = REDUCED ? 0 : Math.sin(t * 2.1 + i * 1.3 + g.seed) * 0.22;
        const a = g.seed * 1.7 + i * 1.9 + drift;
        const rr = Rr * (0.2 + 0.3 * (((i * 37 + Math.floor(g.seed * 100)) % 10) / 10));
        const bx = Math.cos(a) * rr;
        const by = Math.sin(a) * rr * 0.85;
        const bs = 2 + ((i + Math.floor(g.seed * 7)) % 3) * 1.3;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
        ctx.beginPath();
        ctx.arc(bx, by, bs, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(30, 80, 28, 0.42)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
        ctx.beginPath();
        ctx.arc(bx - bs * 0.3, by - bs * 0.3, bs * 0.3, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function drawPickupIcon(type, x, y, s = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (type === 'turbo') {
      ctx.fillStyle = '#fffbe8';
      ctx.strokeStyle = 'rgba(40, 24, 0, 0.78)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(3.5, -13);
      ctx.lineTo(-7, 1.5);
      ctx.lineTo(-0.5, 1.5);
      ctx.lineTo(-3.5, 13);
      ctx.lineTo(7.5, -2.5);
      ctx.lineTo(1, -2.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (type === 'spring') {
      ctx.strokeStyle = '#f4fbff';
      ctx.lineWidth = 3.4;
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.ellipse(0, k * 5.4, 10, 3.6, 0, 0, TAU);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(6, 40, 52, 0.55)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 10.4, 3.2, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#f4fbff';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, 10, 3.6, 0, 0.15, Math.PI - 0.15);
      ctx.stroke();
    } else if (type === 'rubber') {
      ctx.fillStyle = '#fff5f9';
      ctx.strokeStyle = 'rgba(70, 8, 34, 0.8)';
      ctx.lineWidth = 2.4;
      roundRectPath(ctx, -12, -8.5, 24, 17, 5.5);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-3.5, -8.5);
      ctx.lineTo(-3.5, 8.5);
      ctx.strokeStyle = 'rgba(70, 8, 34, 0.45)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = 'rgba(70, 8, 34, 0.32)';
      roundRectPath(ctx, 2, -5.5, 6.5, 11, 2);
      ctx.fill();
    } else if (type === 'glue') {
      ctx.fillStyle = '#f3fff5';
      ctx.strokeStyle = 'rgba(8, 52, 26, 0.8)';
      ctx.lineWidth = 2.4;
      roundRectPath(ctx, -6.5, -12, 13, 16, 3.5);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-6.5, -4);
      ctx.lineTo(6.5, -4);
      ctx.stroke();
      ctx.fillStyle = '#d6ffb0';
      ctx.beginPath();
      ctx.ellipse(0, 8, 5, 6, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.ellipse(-1.6, 5.6, 1.3, 1.9, -0.3, 0, TAU);
      ctx.fill();
    } else if (type === 'tape') {
      ctx.fillStyle = '#f4f2ff';
      ctx.strokeStyle = 'rgba(20, 24, 88, 0.82)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-12, 3);
      ctx.lineTo(-3, -9);
      ctx.lineTo(9, -9);
      ctx.quadraticCurveTo(13, -9, 13, -5);
      ctx.lineTo(13, 6);
      ctx.lineTo(-3, 6);
      ctx.quadraticCurveTo(-12, 6, -12, 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(2, -1.6, 4.2, 0, TAU);
      ctx.fillStyle = '#6c76ff';
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#f4f2ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(2, 6);
      ctx.lineTo(2, 12);
      ctx.lineTo(9, 12);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(20, 24, 88, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawPickups() {
    if (!view.pickups || !view.pickups.length) return;
    const t = view.time;
    for (const pk of view.pickups) {
      const info = POWERUPS[pk.type];
      if (!info) continue;
      const tele = pk.age < PICKUP_TELEGRAPH;
      const remaining = PICKUP_LIFETIME - pk.age;
      ctx.save();
      ctx.translate(pk.x, pk.y);
      if (tele) {
        const u = clamp(pk.age / PICKUP_TELEGRAPH, 0, 1);
        const pulse = REDUCED ? 0.8 : 0.65 + 0.35 * Math.sin(t * 14 + pk.seed);
        ctx.globalAlpha = 0.92;
        ctx.strokeStyle = info.color;
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 5]);
        ctx.lineDashOffset = REDUCED ? 0 : -t * 40;
        ctx.beginPath();
        ctx.arc(0, 0, PICKUP_ICON_R + 8, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.5 + 0.35 * pulse;
        ctx.fillStyle = info.color;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(2, (PICKUP_ICON_R - 2) * u), 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 0.92;
        ctx.lineWidth = 2.4;
        for (let i = 0; i < 4; i++) {
          const a = i * Math.PI / 2 + Math.PI / 4;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * (PICKUP_ICON_R + 12), Math.sin(a) * (PICKUP_ICON_R + 12));
          ctx.lineTo(Math.cos(a) * (PICKUP_ICON_R + 19), Math.sin(a) * (PICKUP_ICON_R + 19));
          ctx.stroke();
        }
      } else {
        const fade = remaining < 1.6 ? clamp(remaining / 1.6, 0, 1) : 1;
        const blink = remaining < 1.6 && !REDUCED ? 0.65 + 0.35 * Math.sin(t * 16 + pk.seed) : 1;
        ctx.globalAlpha = fade * blink;
        const bob = REDUCED ? 0 : Math.sin(t * 3.1 + pk.seed) * 2.2;
        ctx.fillStyle = 'rgba(48, 26, 8, 0.26)';
        ctx.beginPath();
        ctx.ellipse(0, PICKUP_ICON_R - bob + 6, PICKUP_ICON_R * 0.82, PICKUP_ICON_R * 0.36, 0, 0, TAU);
        ctx.fill();
        ctx.translate(0, bob);
        const g = ctx.createRadialGradient(-6, -8, 2, 0, 0, PICKUP_ICON_R + 4);
        g.addColorStop(0, '#fff8e4');
        g.addColorStop(0.24, info.color);
        g.addColorStop(1, info.dark);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, PICKUP_ICON_R, 0, TAU);
        ctx.fill();
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = '#0b0d0c';
        ctx.stroke();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(255, 250, 230, 0.75)';
        ctx.beginPath();
        ctx.arc(0, 0, PICKUP_ICON_R - 4.2, -2.5, -0.7);
        ctx.stroke();
        drawPickupIcon(pk.type, 0, 0, 0.95);
      }
      ctx.restore();
    }
  }

  function draw() {
    if (!view) return;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const sx = (Math.random() * 2 - 1) * shake;
    const sy = (Math.random() * 2 - 1) * shake;

    ctx.save();
    ctx.translate(sx, sy);

    drawBackdrop();
    drawDesk();
    drawPatches();
    drawPickups();

    const alive = view.players.filter((p) => p.alive).sort((a, b) => a.y - b.y);
    for (const p of alive) drawPlayer(p);
    for (const f of fallers) drawFaller(f);

    drawParticles();
    drawFloatTexts();

    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Countdown helpers & snapshot application
  // -------------------------------------------------------------------------
  function setCountdownText(text, isGo) {
    countdownEl.innerHTML = `<span class="${isGo ? 'go' : ''}">${text}</span>`;
  }

  function applySnapshotToClient(snap) {
    view = snap;
    const prev = state;
    state = snap.state;
    if (snap.state === 'countdown') {
      if (countdownEl.classList.contains('hidden')) countdownEl.classList.remove('hidden');
      const n = Math.max(1, Math.ceil(snap.countdownLeft));
      const cur = countdownEl.textContent.trim();
      if (cur !== 'GO!' && cur !== String(n)) setCountdownText(String(n), false);
    } else if (snap.state === 'playing') {
      if (snap.goLeft <= 0) countdownEl.classList.add('hidden');
    } else {
      countdownEl.classList.add('hidden');
    }
    if (snap.state === 'roundEnd' && prev !== 'roundEnd') endRound();
  }

  function buildRosterAndReset() {
    buildRoster();
  }

  // -------------------------------------------------------------------------
  // Solo match lifecycle
  // -------------------------------------------------------------------------
  function startMatch() {
    unlockAudio();
    closeHow();
    clearDeskMainMsg();
    clearDeskLobbyMsg();
    // Starting solo always leaves any online desk/socket behind.
    if (mp.ws || mp.room) leaveOnlineSilently();
    closeSocketQuietly();
    resetMpSession();
    mode = 'solo';
    screen = 'game';
    humanId = selectedId;

    document.body.classList.add('in-game', 'playing');
    document.body.classList.remove('desk-active');
    menuScroll.classList.add('hidden');
    lobby.classList.add('hidden');
    deskLobbyEl.classList.add('hidden');
    gameScreen.classList.remove('hidden');
    setUrlDesk(null);
    soloMatchRecorded = false;

    const seed = ((Date.now() & 0x7fffffff) ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    sim = Sim.createSim({ seed });
    sim.startMatch({ humans: [selectedId], seed });
    soloSnap = sim.snapshot();
    lastSoloDebug = null;
    resultSnap = null;

    resetClientEffects();
    buildRosterAndReset();
    state = soloSnap.state;
    view = soloSnap;
    countdownEl.classList.remove('hidden');
    setCountdownText('3', false);
    updateHud(true);
    updateDashButton();
    updatePowerHud(true);

    setupCanvas();
    fitStage();
    draw();

    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    playSound('beep');
    window.requestAnimationFrame(() => fitStage());
  }

  function applySoloInput() {
    if (!sim || sim.state !== 'playing') return;
    const v = computeInputVector();
    sim.setHumanInput(humanId, v.x, v.y);
  }

  function advanceSoloDebug(seconds) {
    if (mode !== 'solo' || !sim) return debugSnapshot();
    let left = Math.max(0, Number(seconds) || 0);
    let guard = 0;
    while (left > 0.0001 && guard < 60000) {
      const dt = Math.min(STEP, left);
      left -= dt;
      guard++;
      if (sim.state === 'idle' || sim.state === 'roundEnd' || sim.state === 'finishing') break;
      if (sim.state === 'playing') {
        const v = computeInputVector();
        sim.setHumanInput(humanId, v.x, v.y);
      }
      sim.tick(dt);
      if (sim.state === 'finishing' || sim.state === 'roundEnd') break;
    }
    soloSnap = sim.snapshot();
    processEvents(sim.drainEvents(), soloSnap);
    syncRoster(soloSnap);
    applySnapshotToClient(soloSnap);
    view = soloSnap;
    if (screen === 'game') {
      updateHud(true);
      updateDashButton();
      updatePowerHud(true);
      draw();
    }
    return debugSnapshot();
  }

  function finishSoloToLobbySnapshot() {
    if (!sim) return null;
    const d = debugSnapFrom(sim.snapshot(), { lobby: true });
    return d;
  }

  // -------------------------------------------------------------------------
  // Screens & shared overlays
  // -------------------------------------------------------------------------
  function showMainLobby() {
    hideResult();
    document.body.classList.remove('in-game', 'playing', 'desk-active');
    gameScreen.classList.add('hidden');
    deskLobbyEl.classList.add('hidden');
    menuScroll.classList.remove('hidden');
    lobby.classList.remove('hidden');
    screen = 'lobby';
    state = 'lobby';
    countdownEl.classList.add('hidden');
    clearFeed();
    resetInputs();
    clearDeskLobbyMsg();
    window.scrollTo(0, 0);
    menuScroll.scrollTop = 0;
    window.requestAnimationFrame(updateMenuSnap);
    refreshStats();
  }

  function returnToLobby() {
    // Solo Change Ink, or leaving an online desk from the result overlay / brand link.
    if (mode === 'online' || mp.ws || mp.room) leaveOnlineSilently();
    closeSocketQuietly();
    resetMpSession();
    mode = 'solo';
    lastSoloDebug = finishSoloToLobbySnapshot();
    sim = null;
    soloSnap = null;
    view = null;
    resultSnap = null;
    setUrlDesk(null);
    showMainLobby();
    resetHudCaches();
    hidePowerStripDom();
    powerStrip.hidden = true;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    const card = characterGrid.querySelector('.char-card.selected');
    if (card) card.focus({ preventScroll: true });
  }

  function endRound() {
    state = 'roundEnd';
    countdownEl.classList.add('hidden');
    document.body.classList.remove('playing');
    resultSnap = view && view.players ? view : (mp.latest || soloSnap);
    showResult(resultSnap);
    // Online matches are counted server-side when the room sim reaches roundEnd;
    // solo rounds are reported once from here.
    if (mode === 'solo') recordSoloMatch();
  }

  function hideResult() {
    resultOverlay.classList.add('hidden');
    confettiEl.innerHTML = '';
    setResultFeedback('');
  }

  function buildConfettiHTML(w) {
    if (REDUCED) return '';
    const colors = [w.color, '#ccff00', '#19e3ff', '#ff8a1f', '#ff5ca8', '#9b6cff', '#ffe14a', '#fffdf4'];
    let html = '';
    for (let i = 0; i < 42; i++) {
      const left = rand(3, 97).toFixed(1);
      const wpx = Math.round(rand(6, 11));
      const hpx = Math.round(rand(10, 18));
      const color = colors[Math.floor(Math.random() * colors.length)];
      const dur = rand(2.4, 4.2).toFixed(2);
      const delay = rand(0, 1.2).toFixed(2);
      const dx = Math.round(rand(-90, 90));
      const rot = Math.round(rand(360, 900)) * (Math.random() < 0.5 ? -1 : 1);
      html += `<span style="left:${left}%;width:${wpx}px;height:${hpx}px;background:${color};--dur:${dur}s;--delay:${delay}s;--dx:${dx}px;--rot:${rot}deg"></span>`;
    }
    return html;
  }

  function applyResultButtons(room) {
    const isOnline = mode === 'online';
    const isHost = isOnline && !!(room || mp.room) && (room || mp.room).hostId === mp.clientId;
    if (!isOnline) {
      rematchBtn.disabled = false;
      rematchBtn.innerHTML = '<span>Rematch</span><span class="btn-icon" aria-hidden="true">↻</span>';
      changeBtn.disabled = false;
      changeBtn.textContent = 'Change Ink';
    } else if (isHost) {
      rematchBtn.disabled = false;
      rematchBtn.innerHTML = '<span>Rematch</span><span class="btn-icon" aria-hidden="true">↻</span>';
      changeBtn.disabled = false;
      changeBtn.textContent = 'Back to Room Lobby';
    } else {
      rematchBtn.disabled = true;
      rematchBtn.innerHTML = '<span>Waiting for host…</span>';
      changeBtn.disabled = false;
      changeBtn.textContent = 'Leave Room';
    }
  }

  function updateResultControls(room) {
    if (screen !== 'game' || state !== 'roundEnd') return;
    const focusedId = document.activeElement ? document.activeElement.id : '';
    applyResultButtons(room);
    if (focusedId === 'rematchBtn' && rematchBtn.disabled) {
      window.requestAnimationFrame(() => {
        if (state === 'roundEnd' && screen === 'game' && !changeBtn.disabled) changeBtn.focus({ preventScroll: true });
      });
    }
  }

  function showResult(snap) {
    const winner = snap ? snap.players.find((p) => p.id === snap.winnerId) : null;
    if (!winner) return;
    const localP = snap.players.find((p) => p.id === humanId);
    const humanPlace = localP ? localP.placement : null;

    resultCard.style.setProperty('--champ', winner.color);
    championBadge.style.setProperty('--champ', winner.color);
    championImg.src = (CHARS_BY_ID[winner.id] || { sprite: '' }).sprite;
    championImg.alt = `${winner.name}, the winning Ink`;

    resultTitle.textContent = winner.id === humanId ? 'You win!' : `${winner.name} wins!`;
    if (winner.id === humanId) {
      resultSub.textContent = 'You kept your eraser on the desk. The other five are somewhere under the teacher’s desk.';
    } else if (humanPlace) {
      resultSub.textContent = `You finished ${ordinal(humanPlace)}. ${winner.name} shoved the competition aside and kept their eraser on the desk.`;
    } else {
      resultSub.textContent = `${winner.name} kept their eraser on the desk.`;
    }

    statKos.textContent = String(winner.kos);
    statTime.textContent = formatTime(snap.matchTime);
    statPlace.textContent = ordinal(humanPlace || 1);

    const ordered = snap.players.slice().sort((a, b) => (a.placement || 99) - (b.placement || 99));
    placementList.innerHTML = ordered.map((p) => `
      <li class="placement-item${p.placement === 1 ? ' first' : ''}${p.id === humanId ? ' you' : ''}" style="--c:${p.color}">
        <span class="placement-rank">${p.placement}</span>
        <img src="${(CHARS_BY_ID[p.id] || { sprite: '' }).sprite}" alt="">
        <span class="placement-name">${p.name}${p.id === humanId ? ' (you)' : ''}</span>
        <span class="placement-ko">★ ${p.kos}</span>
      </li>
    `).join('');

    confettiEl.innerHTML = buildConfettiHTML(winner);
    setResultFeedback('');
    applyResultButtons(mp.room);
    resultOverlay.classList.remove('hidden');
    window.requestAnimationFrame(() => {
      if (resultOverlay.classList.contains('hidden')) return;
      const target = rematchBtn.disabled ? changeBtn : rematchBtn;
      target.focus({ preventScroll: true });
    });
  }

  // =========================================================================
  // ONLINE DESKS — client transport, room state, desk lobby, netcode
  // =========================================================================
  function setDeskButtonsBusy(on) {
    createDeskBtn.disabled = !!on;
    joinDeskBtn.disabled = !!on;
    window.clearTimeout(mp.busyTimer);
    if (on) {
      mp.busyTimer = window.setTimeout(() => {
        setDeskButtonsBusy(false);
        if (screen === 'lobby') {
          const socketOpen = mp.ws && mp.ws.readyState === WebSocket.OPEN;
          if (!socketOpen) setDeskMainMsg("Can't reach the room server. Solo play still works.", 'error');
        }
      }, 5000);
    }
  }

  function sendRaw(obj) {
    if (!mp.ws || mp.ws.readyState !== WebSocket.OPEN) return false;
    try {
      mp.ws.send(JSON.stringify(obj));
      return true;
    } catch (err) {
      return false;
    }
  }

  function setUrlDesk(code) {
    try {
      if (!window.history || !window.history.replaceState) return;
      const url = new URL(window.location.href);
      if (code) url.searchParams.set('desk', code);
      else url.searchParams.delete('desk');
      window.history.replaceState(null, '', url.pathname + (url.search ? url.search : '') + url.hash);
    } catch (err) { /* ignore */ }
  }

  function resetMpSession() {
    mp.clientId = null;
    mp.room = null;
    mp.epoch = 0;
    mp.seq = 0;
    mp.latest = null;
    mp.latestAt = 0;
    mp.buffer = [];
    mp.localSmooth = null;
    mp.dashSeq = 0;
    mp.sentX = 0;
    mp.sentY = 0;
    mp.sentDash = 0;
    mp.lastInputAt = 0;
    mp.status = mp.ws ? mp.status : 'idle';
    window.clearTimeout(mp.busyTimer);
    window.clearTimeout(mp.copyTimer);
  }

  function closeSocketQuietly() {
    const ws = mp.ws;
    mp.ws = null;
    mp.connecting = null;
    mp.connectReject = null;
    mp.status = 'idle';
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try { ws.close(1000, 'leave'); } catch (err) { /* ignore */ }
    }
  }

  // Leave the current room without any UI transition (used when starting solo).
  function leaveOnlineSilently() {
    const ws = mp.ws;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try { ws.send(JSON.stringify({ type: 'leave', v: PROTOCOL_VERSION })); } catch (err) { /* ignore */ }
    }
    closeSocketQuietly();
  }

  function ensureSocket() {
    if (mp.ws && mp.ws.readyState === WebSocket.OPEN) return Promise.resolve(mp.ws);
    if (mp.connecting) return mp.connecting;
    mp.connecting = new Promise((resolve, reject) => {
      let settled = false;
      let ws = null;
      let timer = 0;
      const finish = (ok, arg) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        mp.connectReject = null;
        if (ok) {
          mp.connecting = null; // ready for later create/join requests on this socket
          resolve(arg);
        } else {
          if (ws && mp.ws === ws) {
            ws.onopen = null; ws.onmessage = null; ws.onerror = null; ws.onclose = null;
            try { ws.close(); } catch (err) { /* ignore */ }
            mp.ws = null;
            mp.status = 'idle';
          }
          mp.connecting = null;
          reject(arg || new Error('offline'));
        }
      };
      if (!/^https?:$/.test(window.location.protocol)) {
        finish(false, new Error('no-server'));
        return;
      }
      try {
        ws = new WebSocket((window.location.protocol === 'https:' ? 'wss://' : 'ws://') + window.location.host + '/ws');
      } catch (err) {
        finish(false, err);
        return;
      }
      mp.ws = ws;
      mp.status = 'connecting';
      mp.connectReject = (err) => finish(false, err);
      timer = window.setTimeout(() => {
        if (!settled) finish(false, new Error('timeout'));
      }, 4000);
      ws.onopen = () => {
        if (mp.ws !== ws) return;
        mp.status = 'open';
        finish(true, ws);
      };
      ws.onmessage = (ev) => {
        if (mp.ws !== ws) return;
        onSocketMessage(ws, ev);
      };
      ws.onerror = () => { /* close handler reports the failure */ };
      ws.onclose = () => {
        if (mp.ws !== ws) return;
        if (mp.connectReject) {
          mp.connectReject(new Error('closed'));
          return;
        }
        onSocketClose(ws);
      };
    });
    return mp.connecting;
  }

  function onSocketClose(ws) {
    if (mp.ws !== ws) return;
    const hadRoom = !!mp.room;
    mp.ws = null;
    mp.status = 'idle';
    mp.connecting = null;
    mp.connectReject = null;
    resetMpSession();
    setDeskButtonsBusy(false);
    if (hadRoom) {
      // Unexpected disconnect while at a desk or in a match.
      mode = 'solo';
      sim = null;
      soloSnap = null;
      view = null;
      lastSoloDebug = null;
      resultSnap = null;
      setUrlDesk(null);
      showMainLobby();
      clearDeskMainMsg();
      setDeskMainMsg('Connection lost. You’re back in the main lobby — solo play still works.', 'error');
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      playBtn.focus({ preventScroll: true });
    } else {
      mode = 'solo';
    }
  }

  function onSocketMessage(ws, ev) {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch (err) {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;
    switch (msg.type) {
      case 'hello':
        break;
      case 'room':
        if (msg.room) {
          setDeskButtonsBusy(false);
          applyRoom(msg.room);
        }
        break;
      case 'state':
        handleStateMessage(msg);
        break;
      case 'error':
        handleServerError(msg);
        break;
      case 'notice':
        handleServerNotice(msg);
        break;
      case 'left':
      case 'pong':
        break;
      default:
        break;
    }
  }

  function handleServerError(msg) {
    setDeskButtonsBusy(false);
    const text = msg && msg.message ? String(msg.message) : 'Something went wrong at the desk.';
    if (screen === 'deskLobby') {
      setDeskLobbyMsg(text, 'error');
      return;
    }
    if (screen === 'game' && mode === 'online') {
      if (state === 'roundEnd' && !resultOverlay.classList.contains('hidden')) {
        setResultFeedback(text);
      } else {
        addFeedMessage(null, null, text, '#ff9b8c', true);
      }
      return;
    }
    // Main lobby (create / join / version errors)
    setDeskMainMsg(text, 'error');
    if (msg && (msg.code === 'bad_code' || msg.code === 'not_found')) {
      deskCodeInput.focus({ preventScroll: true });
      try { deskCodeInput.select(); } catch (err) { /* ignore */ }
    }
  }

  function handleServerNotice(msg) {
    const text = msg && msg.message ? String(msg.message) : '';
    if (!text) return;
    if (screen === 'deskLobby') setDeskLobbyMsg(text, 'info');
    else setDeskMainMsg(text, 'info');
  }

  function handleRoomPhaseLobby(room) {
    setUrlDesk(room.code);
    if (screen !== 'deskLobby') {
      // Entering a desk lobby, or host sent everyone Back to Desk Lobby.
      mp.latest = null;
      mp.buffer = [];
      mp.localSmooth = null;
      mp.epoch = 0;
      mp.seq = 0;
      mp.dashSeq = 0;
      mode = 'online';
      showDeskLobby(room);
    } else {
      renderDeskRoom(room);
    }
  }

  function applyRoom(room) {
    const isNewRoom = !mp.room || mp.room.code !== room.code;
    mp.room = room;
    mp.clientId = room.youClientId;
    if (room.youInk) humanId = room.youInk;
    if (isNewRoom) {
      clearDeskMainMsg();
      clearDeskLobbyMsg();
    }
    if (room.phase === 'lobby') {
      handleRoomPhaseLobby(room);
      return;
    }
    // phase === 'match'
    setUrlDesk(room.code);
    if (screen === 'deskLobby') {
      // Host just started (or rematch state is on its way). Keep the user informed until the first state arrives.
      deskLobbyStatus.textContent = 'Starting match…';
      startDeskBtn.disabled = true;
      return;
    }
    if (screen === 'game' && state === 'roundEnd') {
      updateResultControls(room);
    }
  }

  function showDeskLobby(room) {
    const firstEntry = screen !== 'deskLobby';
    mode = 'online';
    if (room && room.youInk) humanId = room.youInk;
    screen = 'deskLobby';
    state = 'deskLobby';
    hideResult();
    clearFeed();
    resetInputs();
    document.body.classList.remove('in-game', 'playing');
    document.body.classList.add('desk-active');
    menuScroll.classList.add('hidden');
    lobby.classList.add('hidden');
    gameScreen.classList.add('hidden');
    deskLobbyEl.classList.remove('hidden');
    countdownEl.classList.add('hidden');
    resetClientEffects();
    setDeskLobbyMsg('', 'info');
    copyCodeStatus.textContent = '';
    copyCodeBtn.textContent = 'Copy Code';
    renderDeskRoom(room);
    window.scrollTo(0, 0);
    if (firstEntry) {
      window.requestAnimationFrame(() => {
        if (screen !== 'deskLobby') return;
        const isHost = room.hostId === mp.clientId;
        const local = deskSeats.querySelector('.seat-card.you');
        if (isHost && !startDeskBtn.disabled) startDeskBtn.focus({ preventScroll: true });
        else if (local) local.focus({ preventScroll: true });
        else copyCodeBtn.focus({ preventScroll: true });
      });
    }
  }

  function renderDeskRoom(room) {
    deskRoomCode.textContent = room.code;
    try {
      const base = window.location.origin && window.location.origin !== 'null'
        ? window.location.origin + window.location.pathname
        : window.location.pathname;
      deskShareUrl.textContent = `${base}?desk=${room.code}`;
    } catch (err) {
      deskShareUrl.textContent = `?desk=${room.code}`;
    }
    renderDeskSeats(room);
    const isHost = room.hostId === mp.clientId;
    if (isHost) {
      deskLobbyStatus.textContent = `You’re the host · ${room.players} of 6 seats filled. Empty seats become bots when you start.`;
      startDeskBtn.disabled = false;
      startDeskBtn.textContent = 'Start Match';
    } else {
      deskLobbyStatus.textContent = 'Waiting for host to start…';
      startDeskBtn.disabled = true;
      startDeskBtn.textContent = 'Start Match';
    }
  }

  function renderDeskSeats(room) {
    const active = document.activeElement;
    const focusInk = active && active.classList && active.classList.contains('seat-card') ? active.dataset.ink : null;
    deskSeats.innerHTML = CHARACTERS.map((c) => {
      const seat = room.seats.find((s) => s.ink === c.id) || { occupied: false, isYou: false, isHost: false };
      const occupied = !!seat.occupied;
      const isYou = !!seat.isYou;
      const isHost = !!seat.isHost;
      let tags = '';
      if (occupied) {
        if (isYou) tags += '<span class="seat-tag you">YOU</span>';
        if (isHost) tags += '<span class="seat-tag host">HOST</span>';
        if (!isYou && !isHost) tags += '<span class="seat-tag player">PLAYER</span>';
      } else {
        tags += '<span class="seat-tag open">OPEN</span><span class="seat-tag bot">BOT</span>';
      }
      let label;
      if (occupied) {
        if (isYou) label = `${c.name}, your Ink${isHost ? ', host' : ''} — selected`;
        else label = `${c.name}, taken${isHost ? ' by the host' : ' by another player'} — unavailable`;
      } else {
        label = `${c.name}, open seat — becomes a bot if the match starts. Select ${c.name}`;
      }
      const disabled = occupied && !isYou;
      return `<button type="button" class="seat-card${occupied ? ' occupied' : ' empty'}${isYou ? ' you' : ''}${isHost ? ' host' : ''}" data-ink="${c.id}" style="--c:${c.color}" aria-pressed="${isYou ? 'true' : 'false'}" aria-label="${label}"${disabled ? ' disabled' : ''}>
        <span class="seat-art"><img src="${c.sprite}" alt="" draggable="false"></span>
        <span class="seat-meta"><span class="seat-name">${c.name}</span><span class="seat-tags">${tags}</span></span>
        <span class="seat-check" aria-hidden="true">✓</span>
      </button>`;
    }).join('');
    if (focusInk) {
      let target = deskSeats.querySelector(`.seat-card[data-ink="${focusInk}"]`);
      if (!target || target.disabled) target = deskSeats.querySelector('.seat-card.you');
      if (target) target.focus({ preventScroll: true });
    }
  }

  // ----- Main-lobby desk actions -------------------------------------------
  function initDeskFromUrl() {
    try {
      const params = new URLSearchParams(window.location.search);
      const raw = params.get('desk');
      if (!raw) return;
      const code = String(raw).trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      deskCodeInput.value = code;
      if (code.length === 4 && /^[A-HJ-NP-Z2-9]{4}$/.test(code)) {
        setDeskMainMsg(`Room code ${code} is ready. Pick your Ink, then press Join Room.`, 'info');
      } else {
        setDeskMainMsg('That room link doesn’t look right. Room codes use 4 letters or numbers (no 0, O, 1 or I).', 'error');
      }
      window.requestAnimationFrame(() => {
        if (screen === 'lobby') joinDeskBtn.focus({ preventScroll: true });
      });
    } catch (err) { /* ignore */ }
  }

  function deskButtonsOfflineError() {
    setDeskButtonsBusy(false);
    setDeskMainMsg("Can't reach the room server. Solo play still works.", 'error');
  }

  async function createDesk() {
    if (mp.connecting) return;
    unlockAudio();
    playSound('click');
    clearDeskMainMsg();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      deskButtonsOfflineError();
      return;
    }
    setDeskButtonsBusy(true);
    try {
      await ensureSocket();
    } catch (err) {
      deskButtonsOfflineError();
      return;
    }
    if (!sendRaw({ type: 'create', v: PROTOCOL_VERSION, ink: selectedId })) {
      deskButtonsOfflineError();
    }
  }

  function joinFromInput() {
    if (mp.connecting) return;
    unlockAudio();
    clearDeskMainMsg();
    const code = String(deskCodeInput.value || '').trim().toUpperCase();
    deskCodeInput.value = code.slice(0, 4);
    if (code.length !== 4 || !/^[A-HJ-NP-Z2-9]{4}$/.test(code)) {
      setDeskMainMsg('That code doesn’t look right. Room codes use 4 letters or numbers (no 0, O, 1 or I).', 'error');
      deskCodeInput.focus({ preventScroll: true });
      try { deskCodeInput.select(); } catch (err) { /* ignore */ }
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      deskButtonsOfflineError();
      return;
    }
    setDeskButtonsBusy(true);
    ensureSocket().then(() => {
      if (!sendRaw({ type: 'join', v: PROTOCOL_VERSION, code, ink: selectedId })) deskButtonsOfflineError();
    }).catch(() => {
      deskButtonsOfflineError();
    });
  }

  // ----- Desk-lobby actions -------------------------------------------------
  function selectDeskInk(ink) {
    if (!mp.room || mp.room.phase !== 'lobby') return;
    const seat = mp.room.seats.find((s) => s.ink === ink);
    if (!seat || (seat.occupied && !seat.isYou)) return;
    if (seat.isYou) return;
    unlockAudio();
    playSound('select');
    clearDeskLobbyMsg();
    if (!sendRaw({ type: 'selectInk', v: PROTOCOL_VERSION, ink })) {
      setDeskLobbyMsg('You’re offline. Rejoin the room to switch Inks.', 'error');
    }
  }

  function startDeskMatch() {
    if (!mp.room || mp.room.hostId !== mp.clientId) return;
    unlockAudio();
    clearDeskLobbyMsg();
    playSound('click');
    if (!sendRaw({ type: 'start', v: PROTOCOL_VERSION })) {
      setDeskLobbyMsg("Can't reach the room server. Refresh and rejoin the room.", 'error');
    }
  }

  function leaveDesk() {
    if (mp.ws && mp.ws.readyState === WebSocket.OPEN) {
      try { mp.ws.send(JSON.stringify({ type: 'leave', v: PROTOCOL_VERSION })); } catch (err) { /* ignore */ }
    }
    closeSocketQuietly();
    resetMpSession();
    mode = 'solo';
    humanId = selectedId;
    sim = null;
    soloSnap = null;
    view = null;
    resultSnap = null;
    lastSoloDebug = null;
    setUrlDesk(null);
    clearDeskLobbyMsg();
    clearDeskMainMsg();
    setDeskButtonsBusy(false);
    showMainLobby();
    resetHudCaches();
    hidePowerStripDom();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    const card = characterGrid.querySelector('.char-card.selected');
    if (card) card.focus({ preventScroll: true });
  }

  async function copyDeskCode() {
    const code = mp.room ? mp.room.code : '';
    if (!code) return;
    unlockAudio();
    playSound('click');
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(code);
        ok = true;
      }
    } catch (err) { ok = false; }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = code;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch (err) { ok = false; }
    }
    copyCodeStatus.textContent = ok ? `Room code ${code} copied to clipboard.` : `Copy unavailable — the room code is ${code}.`;
    if (ok) {
      copyCodeBtn.textContent = 'Copied!';
      window.clearTimeout(mp.copyTimer);
      mp.copyTimer = window.setTimeout(() => { copyCodeBtn.textContent = 'Copy Code'; }, 1600);
    }
  }

  // ----- Online match state -------------------------------------------------
  function beginOnlineMatch() {
    const firstEntry = screen !== 'game';
    mode = 'online';
    if (mp.room && mp.room.youInk) humanId = mp.room.youInk;
    hideResult();
    clearDeskMainMsg();
    clearDeskLobbyMsg();
    if (firstEntry) {
      resetClientEffects();
      resetInputs();
      screen = 'game';
      document.body.classList.remove('desk-active');
      document.body.classList.add('in-game', 'playing');
      menuScroll.classList.add('hidden');
      lobby.classList.add('hidden');
      deskLobbyEl.classList.add('hidden');
      gameScreen.classList.remove('hidden');
      resultOverlay.classList.add('hidden');
      confettiEl.innerHTML = '';
      buildRoster();
      resetHudCaches();
      hidePowerStripDom();
      setupCanvas();
      fitStage();
    } else {
      // Rematch inside the same game screen: clear round leftovers and reset HUD.
      fallers = [];
      particles = [];
      floatTexts = [];
      shake = 0;
      lastCount = 3;
      hideResult();
      clearFeed();
      resetInputs();
      resetHudCaches();
      hidePowerStripDom();
      resultOverlay.classList.add('hidden');
      confettiEl.innerHTML = '';
      buildRoster();
      resetClientEffects();
      // resetClientEffects cleared the feed/results/hud again; rebuild roster stays intact.
      document.body.classList.add('playing');
    }
    countdownEl.classList.remove('hidden');
    setCountdownText('3', false);
    state = 'countdown';
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    window.requestAnimationFrame(() => fitStage());
    playSound('beep');
  }

  function handleStateMessage(msg) {
    if (!msg.snapshot || typeof msg.snapshot !== 'object') return;
    if (msg.v !== PROTOCOL_VERSION) return;
    const snap = msg.snapshot;
    const now = performance.now() / 1000;
    if (msg.epoch !== mp.epoch) {
      mp.epoch = msg.epoch;
      mp.seq = 0;
      mp.buffer = [];
      mp.localSmooth = null;
      mp.latest = null;
      mp.dashSeq = 0;
      mp.sentX = 0;
      mp.sentY = 0;
      mp.sentDash = 0;
      beginOnlineMatch();
    } else if (screen !== 'game' || mode !== 'online') {
      beginOnlineMatch();
    }
    if (msg.seq <= mp.seq) return;
    mp.seq = msg.seq;
    mp.latest = snap;
    mp.latestAt = now;
    mp.buffer.push({ t: now, snap });
    while (mp.buffer.length > 24) mp.buffer.shift();
    processEvents(msg.events || [], snap);
    syncRoster(snap);
    applySnapshotToClient(snap);
  }

  function buildOnlineView(nowMs, dt) {
    const latest = mp.latest;
    if (!latest) return null;
    const buf = mp.buffer;
    const renderT = nowMs / 1000 - INTERP_DELAY;
    const viewSnap = {
      v: latest.v, state: latest.state, time: latest.time, matchTime: latest.matchTime,
      countdownLeft: latest.countdownLeft, goLeft: latest.goLeft, finishLeft: latest.finishLeft,
      winnerId: latest.winnerId, alive: latest.alive, nextPickupIn: latest.nextPickupIn,
      desk: Object.assign({}, latest.desk),
      pickups: latest.pickups,
      patches: latest.patches,
      players: latest.players.map((p) => Object.assign({}, p))
    };

    if (buf.length >= 1) {
      let a = buf[0];
      let b = buf[buf.length - 1];
      for (let i = buf.length - 1; i >= 0; i--) {
        if (buf[i].t <= renderT) {
          a = buf[i];
          b = buf[i + 1] || buf[i];
          break;
        }
        if (i === 0) { a = buf[0]; b = buf[0]; }
      }
      const span = b.t - a.t;
      const f = span > 0.0001 ? clamp((renderT - a.t) / span, 0, 1) : 0;
      if (a.snap !== b.snap) {
        viewSnap.desk.hw = lerp(a.snap.desk.hw, b.snap.desk.hw, f);
        viewSnap.desk.hh = lerp(a.snap.desk.hh, b.snap.desk.hh, f);
      }
      for (let i = 0; i < viewSnap.players.length; i++) {
        const p = viewSnap.players[i];
        if (p.id === humanId) continue;
        const pa = a.snap.players[i];
        const pb = b.snap.players[i];
        if (pa && pb) {
          p.x = lerp(pa.x, pb.x, f);
          p.y = lerp(pa.y, pb.y, f);
          p.angle = lerpAngle(pa.angle, pb.angle, f);
        }
      }
    }

    // Local player: newest authoritative state, lightly smoothed for rendering only.
    const lpLatest = latest.players.find((p) => p.id === humanId);
    const lp = viewSnap.players.find((p) => p.id === humanId);
    if (lpLatest && lp) {
      if (!mp.localSmooth) mp.localSmooth = { x: lpLatest.x, y: lpLatest.y, angle: lpLatest.angle };
      const sm = mp.localSmooth;
      if (Math.hypot(lpLatest.x - sm.x, lpLatest.y - sm.y) > 140) {
        sm.x = lpLatest.x; sm.y = lpLatest.y; sm.angle = lpLatest.angle;
      } else {
        const k = 1 - Math.exp(-26 * (dt || 1 / 60));
        sm.x = lerp(sm.x, lpLatest.x, k);
        sm.y = lerp(sm.y, lpLatest.y, k);
        sm.angle = lerpAngle(sm.angle, lpLatest.angle, k);
      }
      lp.x = sm.x; lp.y = sm.y; lp.angle = sm.angle;
    }

    viewSnap.time = latest.time + Math.min(0.1, Math.max(0, (performance.now() - mp.latestAt * 1000) / 1000));
    return viewSnap;
  }

  function sendOnlineInput(force) {
    if (mode !== 'online' || !mp.latest || screen !== 'game') return;
    if (mp.latest.state !== 'playing') return;
    if (!mp.ws || mp.ws.readyState !== WebSocket.OPEN) return;
    const v = computeInputVector();
    const rx = Math.round(v.x * 100) / 100;
    const ry = Math.round(v.y * 100) / 100;
    const now = performance.now();
    const changed = rx !== mp.sentX || ry !== mp.sentY || mp.dashSeq !== mp.sentDash;
    if (force || changed || now - mp.lastInputAt > 100) {
      if (sendRaw({ type: 'input', v: PROTOCOL_VERSION, x: rx, y: ry, dashSeq: mp.dashSeq })) {
        mp.sentX = rx;
        mp.sentY = ry;
        mp.sentDash = mp.dashSeq;
        mp.lastInputAt = now;
      }
    }
  }

  function requestDash() {
    if (screen !== 'game' || state !== 'playing') return;
    const local = getLocalPlayer();
    if (!local || !local.alive) return;
    if (mode === 'solo') {
      if (sim) sim.humanDash(humanId);
      return;
    }
    // Online: bump the monotonic dash sequence and send it once with the current vector.
    mp.dashSeq += 1;
    sendOnlineInput(true);
  }

  // ----- Result overlay button handlers ------------------------------------
  function onRematchClick() {
    if (screen !== 'game' || state !== 'roundEnd') return;
    if (mode === 'solo') {
      startMatch();
      return;
    }
    if (!mp.room || mp.room.hostId !== mp.clientId) return;
    clearResultFeedback();
    if (!sendRaw({ type: 'rematch', v: PROTOCOL_VERSION })) setResultFeedback("Can't reach the room server. Try again in a moment.");
  }

  function onChangeClick() {
    if (mode === 'solo') {
      returnToLobby();
      return;
    }
    if (!mp.room) {
      leaveDesk();
      return;
    }
    if (mp.room.hostId === mp.clientId) {
      clearResultFeedback();
      if (!sendRaw({ type: 'toLobby', v: PROTOCOL_VERSION })) setResultFeedback("Can't reach the room server. Try again in a moment.");
    } else {
      leaveDesk();
    }
  }

  function clearResultFeedback() {
    setResultFeedback('');
  }

  // -------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------
  function computeInputVector() {
    let ix = 0;
    let iy = 0;
    if (MOVE_KEYS.left.some((k) => keys.has(k))) ix -= 1;
    if (MOVE_KEYS.right.some((k) => keys.has(k))) ix += 1;
    if (MOVE_KEYS.up.some((k) => keys.has(k))) iy -= 1;
    if (MOVE_KEYS.down.some((k) => keys.has(k))) iy += 1;
    if (joy.active) {
      const jm = Math.hypot(joy.x, joy.y);
      if (jm > 0.22) {
        const strength = Math.min(1, jm);
        ix += (joy.x / jm) * strength;
        iy += (joy.y / jm) * strength;
      }
    }
    const len = Math.hypot(ix, iy);
    if (len > 1) {
      ix /= len;
      iy /= len;
    }
    return { x: ix, y: iy };
  }

  function resetInputs() {
    keys.clear();
    joy.active = false;
    joy.id = null;
    joy.x = 0;
    joy.y = 0;
    if (joystickKnob) joystickKnob.style.transform = 'translate(0px, 0px)';
  }

  function joystickStart(event) {
    if ((screen !== 'game' || state !== 'playing') || joy.active) return;
    event.preventDefault();
    unlockAudio();
    const rect = joystick.getBoundingClientRect();
    joy.active = true;
    joy.id = event.pointerId;
    joy.cx = rect.left + rect.width / 2;
    joy.cy = rect.top + rect.height / 2;
    joy.max = rect.width * 0.3;
    try { joystick.setPointerCapture(event.pointerId); } catch (err) { /* ignore */ }
    joystickMove(event);
  }

  function joystickMove(event) {
    if (!joy.active || event.pointerId !== joy.id) return;
    event.preventDefault();
    let dx = event.clientX - joy.cx;
    let dy = event.clientY - joy.cy;
    const max = joy.max || 36;
    const len = Math.hypot(dx, dy);
    if (len > max) {
      dx *= max / len;
      dy *= max / len;
    }
    joy.x = dx / max;
    joy.y = dy / max;
    joystickKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
  }

  function joystickEnd(event) {
    if (!joy.active || event.pointerId !== joy.id) return;
    joy.active = false;
    joy.id = null;
    joy.x = 0;
    joy.y = 0;
    joystickKnob.style.transform = 'translate(0px, 0px)';
  }

  function isEditableTarget(target) {
    if (!target || !target.tagName) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable === true;
  }

  function bindEvents() {
    playBtn.addEventListener('click', () => startMatch());
    rematchBtn.addEventListener('click', onRematchClick);
    changeBtn.addEventListener('click', onChangeClick);

    brandLink.addEventListener('click', (event) => {
      event.preventDefault();
      if (screen === 'lobby') return;
      if (screen === 'game' && state === 'roundEnd' && mode === 'solo') returnToLobby();
    });

    howBtn.addEventListener('click', () => {
      unlockAudio();
      openHow();
    });
    howClose.addEventListener('click', closeHow);
    howOk.addEventListener('click', closeHow);
    howModal.addEventListener('pointerdown', (event) => {
      if (event.target === howModal) closeHow();
    });

    soundBtn.addEventListener('click', toggleSound);

    // ---- Online desk controls (main lobby)
    createDeskBtn.addEventListener('click', () => { createDesk(); });
    joinDeskForm.addEventListener('submit', (event) => {
      event.preventDefault();
      joinFromInput();
    });
    deskCodeInput.addEventListener('input', () => {
      const clean = String(deskCodeInput.value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      if (deskCodeInput.value !== clean) deskCodeInput.value = clean;
    });
    deskCodeInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        joinFromInput();
      }
    });

    // ---- Desk lobby controls
    copyCodeBtn.addEventListener('click', () => { copyDeskCode(); });
    leaveDeskBtn.addEventListener('click', () => { unlockAudio(); playSound('click'); leaveDesk(); });
    startDeskBtn.addEventListener('click', () => { startDeskMatch(); });
    deskSeats.addEventListener('click', (event) => {
      const card = event.target.closest('.seat-card');
      if (!card || card.disabled) return;
      selectDeskInk(card.dataset.ink);
    });

    const GAME_KEYS = new Set([
      'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space',
      ...MOVE_KEYS.left, ...MOVE_KEYS.right, ...MOVE_KEYS.up, ...MOVE_KEYS.down
    ]);
    const inRound = () => screen === 'game' && state !== 'roundEnd' && state !== 'lobby' && state !== 'deskLobby';

    window.addEventListener('keydown', (event) => {
      const code = event.code;
      if (code === 'Escape' && !howModal.classList.contains('hidden')) {
        closeHow();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(event.target)) return; // let room-code typing work normally

      // Main menu paging (one page per key press) while the menu can snap.
      if (screen === 'lobby' && menuScroll.classList.contains('is-snappable') && !event.repeat) {
        if (code === 'PageDown' || code === 'PageUp' || code === 'Home' || code === 'End') {
          event.preventDefault();
          goToMenuPage(code === 'PageDown' || code === 'End' ? 1 : 0);
          return;
        }
      }

      if (GAME_KEYS.has(code) && inRound()) event.preventDefault();
      if (code === 'Space' && inRound()) event.preventDefault();

      if (event.repeat) return;
      if (code === 'Space' && inRound() && state === 'playing') requestDash();
      if (GAME_KEYS.has(code)) keys.add(code);
    });

    window.addEventListener('keyup', (event) => {
      keys.delete(event.code);
      if (event.code === 'Space' && inRound()) event.preventDefault();
    });

    window.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'touch' && !document.body.classList.contains('touch')) {
        document.body.classList.add('touch');
      }
    }, true);

    const releaseInputs = () => {
      resetInputs();
      if (mode === 'online' && screen === 'game') sendOnlineInput(true);
    };
    window.addEventListener('blur', releaseInputs);
    window.addEventListener('pagehide', releaseInputs);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) releaseInputs();
    });

    joystick.addEventListener('contextmenu', (event) => event.preventDefault());
    dashBtn.addEventListener('contextmenu', (event) => event.preventDefault());
    joystick.addEventListener('pointerdown', joystickStart);
    joystick.addEventListener('pointermove', joystickMove);
    joystick.addEventListener('pointerup', joystickEnd);
    joystick.addEventListener('pointercancel', joystickEnd);
    joystick.addEventListener('lostpointercapture', (event) => {
      if (event.pointerId === joy.id) joystickEnd(event);
    });

    dashBtn.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (screen === 'game' && state === 'playing') {
        unlockAudio();
        requestDash();
      }
    });

    window.addEventListener('resize', () => {
      if (screen === 'game') {
        fitStage();
        setupCanvas();
      }
      if (screen === 'lobby') {
        updateMenuSnap();
        const h = menuScroll.clientHeight;
        if (menuScroll.scrollTop > h * 0.5) menuScroll.scrollTop = h;
      }
    });
    window.addEventListener('load', updateMenuSnap);

    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(() => {
        if (screen === 'game') fitStage();
      });
      ro.observe(stageWrap);
    }

    // Keyboard activation of seat cards works natively (buttons). Copy code status clears when leaving.
  }

  // -------------------------------------------------------------------------
  // Main loop
  // -------------------------------------------------------------------------
  function frame(ts) {
    window.requestAnimationFrame(frame);

    if (!lastTs) lastTs = ts;
    let dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (!(dt > 0)) dt = 0;
    if (dt > 0.1) dt = 0.1;

    if (mode === 'online') {
      if (screen !== 'game' || !mp.latest) return;
      sendOnlineInput(false);
      const latest = mp.latest;
      state = latest.state;
      view = buildOnlineView(ts, dt);
      if (state === 'playing' && latest.goLeft <= 0) countdownEl.classList.add('hidden');
      updateEffects(dt);
      updateHud();
      updateDashButton();
      updatePowerHud();
      draw();
      return;
    }

    // Solo
    if (!sim) return;
    if (sim.state === 'roundEnd') {
      if (state !== 'roundEnd') {
        soloSnap = sim.snapshot();
        applySnapshotToClient(soloSnap);
      }
      view = soloSnap;
      updateEffects(dt);
      updateHud();
      updateDashButton();
      updatePowerHud();
      draw();
      return;
    }
    if (sim.state === 'playing') applySoloInput();
    sim.advance(dt);
    soloSnap = sim.snapshot();
    processEvents(sim.drainEvents(), soloSnap);
    applySnapshotToClient(soloSnap);
    view = soloSnap;
    updateEffects(dt);
    updateHud();
    updateDashButton();
    updatePowerHud();
    draw();
  }

  // -------------------------------------------------------------------------
  // Debug hooks (only with ?debug=1 in the URL — used for automated checks)
  // -------------------------------------------------------------------------
  function debugSnapFrom(s, extra = {}) {
    const lobby = !!extra.lobby;
    return {
      state: lobby ? 'lobby' : s.state,
      matchTime: s.matchTime,
      selectedId,
      humanId,
      winnerId: lobby ? null : s.winnerId,
      placements: s.players.map((p) => p.placement),
      countdown: s.state === 'countdown' ? s.countdownLeft : 0,
      alive: s.alive,
      nextPickupIn: s.nextPickupIn,
      desk: {
        hw: s.desk.hw,
        hh: s.desk.hh,
        shrinking: s.desk.shrinking,
        shrinkIndex: s.desk.shrinkIndex,
        nextShrinkAt: s.desk.nextShrinkAt
      },
      pickups: lobby ? [] : s.pickups.map((pk) => ({
        id: pk.id, type: pk.type, x: pk.x, y: pk.y, age: pk.age,
        telegraph: pk.telegraph, collectible: pk.collectible, expiresIn: pk.expiresIn
      })),
      patches: lobby ? [] : s.patches.map((g) => ({
        id: g.id, ownerId: g.ownerId, x: g.x, y: g.y, radius: g.radius,
        age: g.age, life: g.life, remaining: g.remaining
      })),
      players: s.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        isHuman: p.id === humanId && p.controller === 'human',
        controller: p.controller,
        alive: p.alive,
        x: p.x, y: p.y, vx: p.vx, vy: p.vy,
        dashCooldown: p.dashCooldown, dashTime: p.dashTime,
        dashCharges: lobby ? 1 : p.dashCharges,
        maxDashCharges: lobby ? 1 : p.maxDashCharges,
        dashTurbo: p.dashTurbo,
        turbo: lobby ? 0 : p.turbo,
        tape: lobby ? 0 : p.tape,
        buff: lobby ? null : p.buff,
        buffTime: lobby ? 0 : p.buffTime,
        radius: lobby ? R : p.radius,
        scale: lobby ? 1 : p.scale,
        outMul: lobby ? 1 : p.outMul,
        inMul: lobby ? 1 : p.inMul,
        glueSlow: lobby ? 0 : p.glueSlow,
        tapeGrace: lobby ? 0 : p.tapeGrace,
        tapeFlash: lobby ? 0 : p.tapeFlash,
        kos: p.kos,
        placement: p.placement,
        win: p.win
      }))
    };
  }

  function emptyDebugSnap() {
    return {
      state: 'lobby', matchTime: 0, selectedId, humanId: null, winnerId: null, alive: 0,
      nextPickupIn: Sim.PICKUP_DROP_FIRST,
      desk: { hw: START_HW, hh: START_HH, shrinking: false, shrinkIndex: 0, nextShrinkAt: SHRINK_TIMES[0] },
      pickups: [], patches: [], players: []
    };
  }

  function debugSnapshot() {
    if (mode === 'online') {
      if (mp.latest) return debugSnapFrom(mp.latest);
      const base = emptyDebugSnap();
      base.state = screen === 'deskLobby' ? 'deskLobby' : 'lobby';
      base.humanId = mp.room ? mp.room.youInk : humanId;
      return base;
    }
    if (sim && screen === 'game') return debugSnapFrom(sim.snapshot());
    if (lastSoloDebug) return Object.assign({}, lastSoloDebug, { selectedId });
    return emptyDebugSnap();
  }

  function debugNetInfo() {
    const room = mp.room;
    return {
      mode, screen, state,
      connected: !!(mp.ws && mp.ws.readyState === WebSocket.OPEN),
      status: mp.status,
      code: room ? room.code : null,
      clientId: mp.clientId,
      hostId: room ? room.hostId : null,
      isHost: !!(room && room.hostId === mp.clientId),
      phase: room ? room.phase : null,
      youInk: room ? room.youInk : null,
      players: room ? room.players : 0,
      epoch: mp.epoch,
      seq: mp.seq,
      hasLatest: !!mp.latest,
      seats: room ? room.seats.map((s) => ({ ink: s.ink, occupied: s.occupied, isYou: s.isYou, isHost: s.isHost, clientId: s.clientId })) : []
    };
  }

  function setupDebug() {
    const dbg = {
      snapshot() {
        return debugSnapshot();
      },
      start(charId) {
        if (charId && CHARS_BY_ID[charId]) selectCharacter(charId, false);
        startMatch();
      },
      autoHuman(on = true) {
        if (sim) sim.setAutoHuman(on);
      },
      skipCountdown() {
        if (sim) sim.debugSkipCountdown();
        else if (mode === 'online') dbg.test('skip', {});
      },
      rematch() {
        startMatch();
      },
      lobby() {
        returnToLobby();
      },
      spawnPickup(type, x, y) {
        if (mode !== 'solo' || !sim) return null;
        return sim.debugSpawnPickup(type, x, y);
      },
      grantPower(type, playerId) {
        if (mode !== 'solo' || !sim) return debugSnapshot();
        const pid = playerId || humanId;
        sim.debugGrantPower(pid, type);
        soloSnap = sim.snapshot();
        view = soloSnap;
        updatePowerHud(true);
        updateDashButton();
        return debugSnapshot();
      },
      setPickupTimer(seconds = 0) {
        if (!sim) return 0;
        return sim.debugSetPickupTimer(seconds);
      },
      placePlayer(playerId, x, y, vx = 0, vy = 0) {
        if (!sim) return debugSnapshot();
        sim.debugPlacePlayer(playerId, x, y, vx, vy);
        soloSnap = sim.snapshot();
        view = soloSnap;
        return debugSnapshot();
      },
      rollPickupType() {
        return sim ? sim.debugRollPickupType() : null;
      },
      dash(playerId, dx, dy) {
        if (!sim) return false;
        return sim.debugDash(playerId, dx, dy);
      },
      freezeBots(on = true) {
        if (sim) sim.setFreezeBots(on);
      },
      advance(seconds = 1) {
        return advanceSoloDebug(seconds);
      },
      // Multiplayer inspection + test-only server hook (test mode servers only).
      net() {
        return debugNetInfo();
      },
      test(action, payload) {
        if (!mp.ws || mp.ws.readyState !== WebSocket.OPEN) return false;
        return sendRaw(Object.assign({ type: 'test', v: PROTOCOL_VERSION, action }, payload || {}));
      },
      dropConnection() {
        // Debug-only: emulate an unexpected server-side socket close so the
        // "Connection lost" UI can be exercised without killing the server.
        const ws = mp.ws;
        if (!ws) return false;
        onSocketClose(ws);
        closeSocketQuietly();
        return true;
      },
      stats() {
        return Object.assign({}, menuStats);
      },
      refreshStats() {
        return refreshStats().then(() => Object.assign({}, menuStats));
      }
    };
    window.__eraserDebug = dbg;
  }

  // -------------------------------------------------------------------------
  // Init
  // -------------------------------------------------------------------------
  function init() {
    if (COARSE) document.body.classList.add('touch');

    buildPicker();
    bindEvents();
    initMenuScroll();
    updateSoundBtn();
    refreshStats();
    updateMenuSnap();

    let initial = 'lime';
    try {
      const saved = localStorage.getItem('eraserShoveChar');
      if (saved && CHARS_BY_ID[saved]) initial = saved;
    } catch (err) { /* ignore */ }
    selectCharacter(initial, false);

    setupCanvas();
    initDeskFromUrl();

    if (DEBUG) setupDebug();

    window.requestAnimationFrame(frame);

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (screen === 'game' && view) draw();
        if (screen === 'lobby') updateMenuSnap();
      }).catch(() => {});
    }
  }

  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const COARSE = window.matchMedia('(pointer: coarse)').matches;
  const DEBUG = new URLSearchParams(location.search).has('debug');

  Promise.all(CHARACTERS.map((c) => loadImage(c.sprite).then((img) => {
    spriteImages[c.id] = img;
  }))).then(init).catch(init);
})();
