/* ==========================================================================
   ERASER SHOVE — Final Bell
   A single-file Canvas game: 6 Inks, 1 shrinking desk, last eraser standing.
   ========================================================================== */
(() => {
  'use strict';

  // -------------------------------------------------------------------------
  // Constants
  // -------------------------------------------------------------------------
  const TAU = Math.PI * 2;
  const W = 1000;
  const H = 640;
  const ASPECT = W / H;
  const CX = 500;
  const CY = 338;

  const START_HW = 446;
  const START_HH = 274;
  const R = 31;
  const EDGE_PAD = 2.5;

  const MOVE_ACCEL = 1900;
  const MOVE_DRAG = 7.2;
  const DASH_SPEED = 860;
  const DASH_TIME = 0.22;
  const DASH_DRAG = 5.2;
  const DASH_BONUS = 260;
  const DASH_COOLDOWN = 1.3;

  // Desk pacing: a bigger desk and slower shrink keep a normal round around
  // 1:35-1:55. With START 446x274 and factor 0.90 there are 28 useful shrinks;
  // first shrink at 13s, gaps ease from 8.0s down to 2.0s, forced collapse ~109s.
  const SHRINK_WARN = 2.4;
  const SHRINK_DUR = 1.15;
  const SHRINK_FACTOR = 0.90;
  const SHRINK_START = 13.0;
  const SHRINK_GAP_START = 8.0;
  const SHRINK_GAP_STEP = 0.4;
  const SHRINK_GAP_MIN = 2.0;
  const COUNTDOWN = 3.0;
  const FINISH_DELAY = 1.25;

  // ---------------------------------------------------------------------------
  // Pickups & power-ups (automatic on contact; no extra controls)
  // ---------------------------------------------------------------------------
  const POWER_TYPES = ['turbo', 'spring', 'rubber', 'glue', 'tape'];
  const POWERUPS = {
    turbo:  { name: 'Turbo Tip',       short: 'TURBO!',       color: '#ffb300', dark: '#7a4a00', blurb: 'Next dash: +30% speed, ×1.5 shove bonus.' },
    spring: { name: 'Spare Spring',    short: 'SPARE SPRING!', color: '#1fb9e6', dark: '#075a73', blurb: 'Two dash charges for 6 seconds.' },
    rubber: { name: 'Big Rubber',      short: 'BIG RUBBER!',   color: '#ff4f8f', dark: '#8c1b4b', blurb: 'Bigger, heavier and slower for 9 seconds.' },
    glue:   { name: 'Glue Stick',      short: 'GLUE STICK!',   color: '#2fae62', dark: '#135c31', blurb: 'Dashes leave sticky patches for 8 seconds.' },
    tape:   { name: 'Correction Tape', short: 'TAPE!',         color: '#6c76ff', dark: '#2e35a8', blurb: 'Saves your next fall.' }
  };
  // Starting spawn weights (Turbo 24, Spare 22, Big Rubber 20, Glue 22, Tape 12).
  const PICKUP_WEIGHTS = { turbo: 24, spring: 22, rubber: 20, glue: 22, tape: 12 };
  const PICKUP_DROP_FIRST = 4.0;        // first drop ~4s after GO
  const PICKUP_DROP_MIN = 6.0;          // then one every 6-7.5s
  const PICKUP_DROP_MAX = 7.5;
  const PICKUP_MAX_ACTIVE = 2;          // uncollected pickups (telegraphs count too)
  const PICKUP_LIFETIME = 12;           // total seconds a pickup exists, including the 0.8s telegraph
  const PICKUP_TELEGRAPH = 0.8;         // landing-marker time before it can be collected
  const PICKUP_COLLECT_PAD = 18;        // collect radius = player's current radius + this
  const PICKUP_EDGE_MARGIN = 52;        // usable margin from the safe-zone edge at spawn
  const PICKUP_MIN_PLAYER_DIST = 70;    // never spawn closer than this to a living player
  const PICKUP_PLACE_RETRIES = 30;
  const PICKUP_DESPAWN_INSET = 2;       // "inside the safe area" tolerance
  const PICKUP_TAPE_MIN_SHRINK = 1;     // Correction Tape needs at least one desk shrink
  const PICKUP_ICON_R = 21;             // drawn plate radius on the desk

  // Turbo Tip
  const TURBO_SPEED_MUL = 1.3;
  const TURBO_BONUS_MUL = 1.5;
  // Spare Spring
  const SPRING_DURATION = 6.0;
  const SPRING_MAX_CHARGES = 2;
  // Big Rubber
  const RUBBER_DURATION = 9.0;
  const RUBBER_SCALE = 1.35;
  const RUBBER_OUT_MUL = 1.4;
  const RUBBER_IN_MUL = 0.75;
  const RUBBER_SLOW_MUL = 0.88;         // normal movement 12% slower
  // Glue Stick
  const GLUE_DURATION = 8.0;
  const GLUE_PATCH_RADIUS = 46;
  const GLUE_PATCH_LIFE = 6.0;
  const GLUE_PATCH_MAX = 3;             // per player; oldest expires first
  const GLUE_SLOW_MUL = 0.65;           // 35% slower normal movement
  const GLUE_LINGER = 1.2;
  // Correction Tape
  const TAPE_GRACE = 0.55;
  const TAPE_MARGIN = 12;
  const TAPE_NUDGE = 150;

  // KO credit: the last rival to bump you within this window gets the KO.
  const KO_CREDIT_WINDOW = 3.5;

  // Bots: how far a whiffed dash carries them (dash + braking) and how much
  // room they keep between their centre and the upcoming edge.
  const BOT_DASH_REACH = 132;
  const BOT_EDGE_PAD = 10;
  const BOT_DASH_PAD = 8;
  const BOT_SAFE_LOOKAHEAD = 0.3;

  // Once the desk has collapsed past the force point the surface is so small
  // that erasers can overlap forever without either one crossing the edge.
  // Steady separating pressure on overlapping pairs guarantees the round ends.
  const ENDGAME_PUSH = 300;

  // Number of shrinks after which two erasers can no longer both fit on the
  // desk. A live eraser's centre may sit up to EDGE_PAD past the edge, so the
  // farthest two centres can be is 2*hypot(hw+pad, hh+pad); once that is under
  // 2*R the two must overlap, the collision separates them and at least one
  // drops. With START 446x274 and factor 0.90 that is the 28th shrink (~109s
  // into the round; see buildShrinkTimes), which caps every round.
  function findForceIndex() {
    for (let n = 1; n <= 40; n++) {
      const hw = START_HW * Math.pow(SHRINK_FACTOR, n) + EDGE_PAD;
      const hh = START_HH * Math.pow(SHRINK_FACTOR, n) + EDGE_PAD;
      if (hw * hw + hh * hh < R * R) return n;
    }
    return 40;
  }
  const FORCE_INDEX = findForceIndex();

  const COARSE = window.matchMedia('(pointer: coarse)').matches;
  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DEBUG = new URLSearchParams(location.search).has('debug');

  const CHARACTERS = [
    { id: 'lime',   name: 'Lime',   role: 'Team Captain',  color: '#ccff00', dark: '#8fbf00', light: '#ecff8f', sprite: 'assets/characters/lime.png' },
    { id: 'cyan',   name: 'Cyan',   role: 'Tech Whiz',     color: '#19e3ff', dark: '#0b97ba', light: '#9bf3ff', sprite: 'assets/characters/cyan.png' },
    { id: 'orange', name: 'Orange', role: 'Sports Ace',    color: '#ff8a1f', dark: '#c35a00', light: '#ffc284', sprite: 'assets/characters/orange.png' },
    { id: 'pink',   name: 'Pink',   role: 'Art Club',      color: '#ff5ca8', dark: '#c42b75', light: '#ffb2d4', sprite: 'assets/characters/pink.png' },
    { id: 'violet', name: 'Violet', role: 'Strategist',    color: '#9b6cff', dark: '#6439cc', light: '#d2bcff', sprite: 'assets/characters/violet.png' },
    { id: 'yellow', name: 'Yellow', role: 'Class Clown',   color: '#ffe14a', dark: '#bf990c', light: '#fff4ad', sprite: 'assets/characters/yellow.png' }
  ];
  const CHARS_BY_ID = Object.fromEntries(CHARACTERS.map((c) => [c.id, c]));

  const SPAWN_ANGLES = [-Math.PI / 2, -Math.PI / 6, Math.PI / 6, Math.PI / 2, (5 * Math.PI) / 6, (7 * Math.PI) / 6];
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

  const howModal = $('howModal');
  const howClose = $('howClose');
  const howOk = $('howOk');

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------
  let state = 'lobby'; // lobby | countdown | playing | finishing | roundEnd
  let selectedId = 'lime';
  let players = [];
  let human = null;
  let winner = null;
  let matchTime = 0;
  let time = 0;
  let countdownLeft = 0;
  let goLeft = 0;
  let finishLeft = 0;
  let finishAnnounced = false;
  let lastCount = 3;

  let desk = createDeskState();
  let shrinkTimes = buildShrinkTimes();
  let fallers = [];
  let particles = [];
  let floatTexts = [];
  let shake = 0;
  let lastBumpSfxTime = -10;

  // Pickups (telegraphing or landed), sticky glue patches, and spawn pacing.
  let pickups = [];
  let patches = [];
  let pickupSeq = 0;
  let patchSeq = 0;
  let pickupTimer = PICKUP_DROP_FIRST;
  let pickupSpawnEnabled = true;

  const POWER_ICON_SVG = {
    spring: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4.5h13l-9 4h11l-9 4h11l-9 4h10"/><path d="M7 20.5h8"/></svg>',
    rubber: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"><rect x="3.5" y="7" width="17" height="11" rx="3.4"/><path d="M8.5 7v11M15.5 7v11"/></svg>',
    glue: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M9 3h6v3.2l2 2.8V19a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9l2-2.8V3Z"/><path d="M11 12.5h2v4h-2z" fill="currentColor" stroke="none"/></svg>'
  };

  let DPR = 1;
  let lastTs = 0;
  let debugAutoHuman = false;
  let debugFreezeBots = false;

  const keys = new Set();
  const joy = { active: false, id: null, x: 0, y: 0, cx: 0, cy: 0, max: 36 };
  const spriteImages = {};
  const hudCache = { time: '', alive: '', label: '', value: '', fill: '', mode: 'none' };
  const powerHudCache = { any: null, buff: null, name: '', time: '', turbo: null, tape: null };
  const feedTimers = [];
  let audioCtx = null;
  let noiseBuffer = null;
  let muted = false;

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
    let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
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

  function buildShrinkTimes() {
    const times = [];
    let t = SHRINK_START;
    let gap = SHRINK_GAP_START;
    // FORCE_INDEX scheduled shrinks plus two "doom" fallbacks, so the schedule
    // can never run dry while a round is still being played.
    for (let i = 0; i < FORCE_INDEX + 2; i++) {
      times.push(t);
      gap = Math.max(SHRINK_GAP_MIN, gap - SHRINK_GAP_STEP);
      t += gap;
    }
    return times;
  }

  // Desk half-size after n shrinks. Past FORCE_INDEX (never reached in a normal
  // round) the desk keeps collapsing by half each step so a round always ends.
  function deskSizeFor(n) {
    const k = Math.min(n, FORCE_INDEX);
    let scale = Math.pow(SHRINK_FACTOR, k);
    if (n > FORCE_INDEX) scale *= Math.pow(0.5, n - FORCE_INDEX);
    return { hw: START_HW * scale, hh: START_HH * scale };
  }

  function createDeskState() {
    return {
      hw: START_HW,
      hh: START_HH,
      fromHw: START_HW,
      fromHh: START_HH,
      toHw: START_HW,
      toHh: START_HH,
      shrinkIndex: 0,
      shrinking: false,
      shrinkT: 0,
      lastWarned: -1
    };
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
  // Image loading & lobby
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
    if (state === 'lobby' || state === 'roundEnd') howBtn.focus({ preventScroll: true });
  }

  function returnToLobby() {
    hideResult();
    document.body.classList.remove('in-game', 'playing');
    gameScreen.classList.add('hidden');
    lobby.classList.remove('hidden');
    state = 'lobby';
    winner = null;
    countdownEl.classList.add('hidden');
    clearFeed();
    resetInputs();
    clearPowerEffects();
    updatePowerHud(true);
    window.scrollTo(0, 0);
    const card = characterGrid.querySelector('.char-card.selected');
    if (card) card.focus({ preventScroll: true });
  }

  // -------------------------------------------------------------------------
  // Match setup
  // -------------------------------------------------------------------------
  function createPlayer(cfg, index, isHuman) {
    const angle = SPAWN_ANGLES[index];
    const x = CX + 235 * Math.cos(angle);
    const y = CY + 140 * Math.sin(angle);
    const fx = CX - x;
    const fy = CY - y;
    const fl = Math.hypot(fx, fy) || 1;
    return {
      id: cfg.id,
      cfg,
      name: cfg.name,
      color: cfg.color,
      dark: cfg.dark,
      light: cfg.light,
      isHuman,
      seed: Math.random() * 10,
      x,
      y,
      vx: 0,
      vy: 0,
      angle: Math.atan2(fy, fx) + Math.PI / 2,
      faceX: fx / fl,
      faceY: fy / fl,
      input: { x: 0, y: 0 },
      dashCooldown: isHuman ? 0 : 0.65 + Math.random() * 0.65,
      dashTime: 0,
      dashHits: new Set(),
      alive: true,
      placement: null,
      kos: 0,
      lastHitBy: null,
      lastHitTime: -99,
      flash: 0,
      win: false,
      aiAggro: 0.38 + Math.random() * 0.4,
      aiOrbit: Math.random() < 0.5 ? -1 : 1,
      aiStandoff: 16 + Math.random() * 18,
      aiThink: 0.12 + Math.random() * 0.3,
      aiBrake: false,
      aiBrakeT: 0,
      // Power-up state (see applyBuff / tryDash / resolveCollision)
      radius: R,
      scale: 1,
      outMul: 1,
      inMul: 1,
      turbo: 0,
      tape: 0,
      buff: null,
      buffTime: 0,
      maxDashCharges: 1,
      dashCharges: 1,
      dashTurbo: false,
      glueSlow: 0,
      tapeGrace: 0,
      tapeFlash: 0,
      aiPickupId: null,
      aiPickupT: 0.4 + Math.random() * 0.9,
      chipEl: null,
      koEl: null,
      spriteImg: spriteImages[cfg.id] || null
    };
  }

  function buildRoster() {
    roster.innerHTML = players.map((p) => `
      <div class="roster-chip${p.isHuman ? ' you' : ''}" data-id="${p.id}" style="--c:${p.color}">
        <div class="roster-avatar"><img src="${p.cfg.sprite}" alt=""></div>
        <div class="roster-meta">
          <span class="roster-name">${p.name}${p.isHuman ? '<span class="roster-you">YOU</span>' : ''}</span>
          <span class="roster-role">${p.cfg.role}</span>
        </div>
        <span class="roster-ko"><span class="star">★</span> 0</span>
      </div>
    `).join('');
    players.forEach((p) => {
      p.chipEl = roster.querySelector(`.roster-chip[data-id="${p.id}"]`);
      p.koEl = p.chipEl ? p.chipEl.querySelector('.roster-ko') : null;
    });
  }

  function updateChipKO(p) {
    if (p.koEl) p.koEl.innerHTML = `<span class="star">★</span> ${p.kos}`;
  }

  function startMatch() {
    unlockAudio();
    closeHow();
    hideResult();
    clearFeed();
    resetInputs();

    document.body.classList.add('in-game', 'playing');
    lobby.classList.add('hidden');
    gameScreen.classList.remove('hidden');

    state = 'countdown';
    countdownLeft = COUNTDOWN;
    lastCount = 3;
    goLeft = 0;
    finishLeft = 0;
    finishAnnounced = false;
    matchTime = 0;
    time = 0;
    shake = 0;
    lastBumpSfxTime = -10;
    winner = null;
    debugAutoHuman = false;
    debugFreezeBots = false;
    desk = createDeskState();
    shrinkTimes = buildShrinkTimes();
    fallers = [];
    particles = [];
    floatTexts = [];
    clearPowerEffects();
    players = CHARACTERS.map((cfg, i) => createPlayer(cfg, i, cfg.id === selectedId));
    human = players.find((p) => p.isHuman) || players[0];
    buildRoster();

    countdownEl.classList.remove('hidden');
    setCountdownText('3', false);
    hudCache.time = '';
    hudCache.alive = '';
    hudCache.label = '';
    hudCache.value = '';
    hudCache.fill = '';
    hudCache.mode = 'none';

    setupCanvas();
    fitStage();
    updateHud(true);
    updatePowerHud(true);
    updateDashButton();
    draw();

    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }

    playSound('beep');
    window.requestAnimationFrame(() => fitStage());
  }

  function startPlaying() {
    state = 'playing';
    matchTime = 0;
    goLeft = 0.5;
    setCountdownText('GO!', true);
    playSound('go');
    document.body.classList.add('playing');
    updateHud(true);
    updateDashButton();
  }

  // -------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------
  function resetInputs() {
    keys.clear();
    joy.active = false;
    joy.id = null;
    joy.x = 0;
    joy.y = 0;
    if (joystickKnob) joystickKnob.style.transform = 'translate(0px, 0px)';
    if (human) {
      human.input.x = 0;
      human.input.y = 0;
    }
  }

  function setHumanInput(p) {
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
    p.input.x = ix;
    p.input.y = iy;
  }

  function joystickStart(event) {
    // Countdown is allowed so a thumb can rest on the stick before "GO!".
    if ((state !== 'playing' && state !== 'countdown') || joy.active) return;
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

  function bindEvents() {
    playBtn.addEventListener('click', () => startMatch());
    rematchBtn.addEventListener('click', () => startMatch());
    changeBtn.addEventListener('click', () => returnToLobby());

    brandLink.addEventListener('click', (event) => {
      event.preventDefault();
      if (state === 'lobby' || state === 'roundEnd') returnToLobby();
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

    const GAME_KEYS = new Set([
      'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space',
      ...MOVE_KEYS.left, ...MOVE_KEYS.right, ...MOVE_KEYS.up, ...MOVE_KEYS.down
    ]);
    const inRound = () => state === 'playing' || state === 'countdown' || state === 'finishing';

    window.addEventListener('keydown', (event) => {
      const code = event.code;
      if (code === 'Escape' && !howModal.classList.contains('hidden')) {
        closeHow();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      if (GAME_KEYS.has(code) && inRound()) {
        event.preventDefault();
      }
      // Space only ever dashes while a round is live; during countdown,
      // playing and finishing it must not re-click a focused UI button.
      // On the result overlay, Space is left alone so it can activate
      // Rematch / Change Ink like any other button.
      if (code === 'Space' && inRound()) {
        event.preventDefault();
      }

      if (event.repeat) return;
      if (code === 'Space' && state === 'playing' && human && human.alive) {
        tryDash(human);
      }
      if (GAME_KEYS.has(code)) keys.add(code);
    });

    window.addEventListener('keyup', (event) => {
      keys.delete(event.code);
      // Keep Space from activating anything that gained focus while the round
      // was running; on the result overlay it behaves as a normal button key.
      if (event.code === 'Space' && inRound()) event.preventDefault();
    });

    // Hybrid devices (touch laptop): reveal the touch controls on first touch.
    window.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'touch' && !document.body.classList.contains('touch')) {
        document.body.classList.add('touch');
      }
    }, true);

    window.addEventListener('blur', resetInputs);
    window.addEventListener('pagehide', resetInputs);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) resetInputs();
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
      if (state === 'playing' && human && human.alive) {
        unlockAudio();
        tryDash(human);
      }
    });

    window.addEventListener('resize', () => {
      if (state === 'countdown' || state === 'playing' || state === 'finishing') {
        fitStage();
        setupCanvas();
      }
    });

    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(() => {
        if (state === 'countdown' || state === 'playing' || state === 'finishing') fitStage();
      });
      ro.observe(stageWrap);
    }
  }

  // -------------------------------------------------------------------------
  // Pickups & power-ups
  // -------------------------------------------------------------------------
  function buffDuration(type) {
    if (type === 'spring') return SPRING_DURATION;
    if (type === 'rubber') return RUBBER_DURATION;
    if (type === 'glue') return GLUE_DURATION;
    return 0;
  }

  // End a timed buff and undo its passive stats. `announce` is used for natural
  // expiry (silent when a new buff replaces the old one).
  function clearBuff(p, announce = false) {
    if (!p.buff) return;
    const was = p.buff;
    p.buff = null;
    p.buffTime = 0;
    if (was === 'spring') {
      p.maxDashCharges = 1;
      p.dashCharges = Math.min(p.dashCharges, 1);
      if (p.dashCharges >= p.maxDashCharges) p.dashCooldown = 0;
    } else if (was === 'rubber') {
      p.scale = 1;
      p.radius = R;
      p.outMul = 1;
      p.inMul = 1;
    }
    if (announce && p.isHuman && state === 'playing') {
      playSound('expire');
      addFeedMessage(null, null, `${POWERUPS[was].name} wore off.`, POWERUPS[was].color, true);
    }
  }

  // One timed buff slot: same type refreshes the full duration, a different
  // type replaces the old buff. Buffs never stack.
  function applyTimedBuff(p, type) {
    if (p.buff === type) {
      p.buffTime = buffDuration(type);
      return;
    }
    if (p.buff) clearBuff(p, false);
    p.buff = type;
    p.buffTime = buffDuration(type);
    if (type === 'spring') {
      p.maxDashCharges = SPRING_MAX_CHARGES;
      p.dashCharges = SPRING_MAX_CHARGES;
      p.dashCooldown = 0;
    } else if (type === 'rubber') {
      p.scale = RUBBER_SCALE;
      p.radius = R * RUBBER_SCALE;
      p.outMul = RUBBER_OUT_MUL;
      p.inMul = RUBBER_IN_MUL;
    }
  }

  function stripPlayerPower(p) {
    p.buff = null;
    p.buffTime = 0;
    p.scale = 1;
    p.radius = R;
    p.outMul = 1;
    p.inMul = 1;
    p.turbo = 0;
    p.tape = 0;
    p.maxDashCharges = 1;
    p.dashCharges = 1;
    p.dashTurbo = false;
    p.glueSlow = 0;
    p.tapeGrace = 0;
    p.tapeFlash = 0;
    p.aiPickupId = null;
  }

  function resetPowerHudCache() {
    powerHudCache.any = null;
    powerHudCache.buff = null;
    powerHudCache.name = '';
    powerHudCache.time = '';
    powerHudCache.turbo = null;
    powerHudCache.tape = null;
  }

  // Remove every pickup, patch, buff and charge. Used by startMatch, rematch,
  // return to lobby and when a round finishes.
  function clearPowerEffects() {
    pickups = [];
    patches = [];
    pickupTimer = PICKUP_DROP_FIRST;
    for (const p of players) {
      if (p) stripPlayerPower(p);
    }
    resetPowerHudCache();
    powerStrip.hidden = true;
    powerBuff.hidden = true;
    powerTurbo.hidden = true;
    powerTape.hidden = true;
    if (dashBtn) dashBtn.classList.remove('dual');
  }

  function collectPickup(p, pk) {
    const info = POWERUPS[pk.type];
    if (pk.type === 'turbo') {
      p.turbo = 1;
    } else if (pk.type === 'tape') {
      p.tape = 1;
    } else {
      applyTimedBuff(p, pk.type);
    }
    playSound('pickup');
    floatTexts.push({
      x: clamp(p.x, 96, W - 96),
      y: Math.max(44, p.y - 78),
      text: info.short,
      color: info.color,
      life: 0,
      max: 1.0
    });
    addFeedMessage(
      null,
      null,
      p.isHuman ? `You picked up ${info.name} — ${info.blurb}` : `${p.name} grabbed ${info.name}.`,
      info.color,
      p.isHuman
    );
  }

  // Spawn weights with rerolls: a type already active on the desk, or
  // Correction Tape before the first shrink, is rerolled and eventually skipped.
  function rollPickupType() {
    const active = new Set(pickups.map((pk) => pk.type));
    let total = 0;
    for (const t of POWER_TYPES) total += PICKUP_WEIGHTS[t];
    for (let attempt = 0; attempt < 12; attempt++) {
      let roll = Math.random() * total;
      let type = POWER_TYPES[POWER_TYPES.length - 1];
      for (const t of POWER_TYPES) {
        roll -= PICKUP_WEIGHTS[t];
        if (roll <= 0) { type = t; break; }
      }
      if (active.has(type)) continue;
      if (type === 'tape' && desk.shrinkIndex < PICKUP_TAPE_MIN_SHRINK) continue;
      return type;
    }
    return null;
  }

  function spawnPickupAt(type, x, y) {
    const pk = { id: ++pickupSeq, type, x, y, age: 0, seed: Math.random() * 10 };
    pickups.push(pk);
    return pk;
  }

  function trySpawnPickup(forcedType = null) {
    if (!forcedType && pickups.length >= PICKUP_MAX_ACTIVE) return null;
    const safe = getSafeHalf();
    const limX = safe.hw - PICKUP_EDGE_MARGIN;
    const limY = safe.hh - PICKUP_EDGE_MARGIN;
    if (limX < 16 || limY < 16) return null;
    const type = forcedType || rollPickupType();
    if (!type || !POWERUPS[type]) return null;
    for (let i = 0; i < PICKUP_PLACE_RETRIES; i++) {
      const x = CX + rand(-limX, limX);
      const y = CY + rand(-limY, limY);
      let ok = true;
      for (const p of players) {
        if (!p.alive) continue;
        if (Math.hypot(p.x - x, p.y - y) < PICKUP_MIN_PLAYER_DIST) { ok = false; break; }
      }
      if (!ok) continue;
      return spawnPickupAt(type, x, y);
    }
    return null;
  }

  function updatePickupSpawning(dt) {
    if (pickups.length >= PICKUP_MAX_ACTIVE) {
      // Keep the cadence steady; a drop that lands while two are waiting is skipped.
      pickupTimer = Math.max(0, pickupTimer - dt);
      if (pickupTimer <= 0) pickupTimer = rand(PICKUP_DROP_MIN, PICKUP_DROP_MAX);
      return;
    }
    pickupTimer -= dt;
    if (pickupTimer > 0) return;
    trySpawnPickup();
    pickupTimer = rand(PICKUP_DROP_MIN, PICKUP_DROP_MAX);
  }

  function updatePickups(dt) {
    for (let i = pickups.length - 1; i >= 0; i--) {
      const pk = pickups[i];
      pk.age += dt;
      if (pk.age >= PICKUP_LIFETIME) {
        pickups.splice(i, 1);
        continue;
      }
      if (pk.age < PICKUP_TELEGRAPH) continue;
      for (const p of players) {
        if (!p.alive) continue;
        if (Math.hypot(p.x - pk.x, p.y - pk.y) <= p.radius + PICKUP_COLLECT_PAD) {
          pickups.splice(i, 1);
          collectPickup(p, pk);
          break;
        }
      }
    }
  }

  // Called right after updateDesk so shrink/move cut-offs take effect at once.
  function prunePickupsToDesk() {
    for (let i = pickups.length - 1; i >= 0; i--) {
      const pk = pickups[i];
      if (Math.abs(pk.x - CX) > desk.hw - PICKUP_DESPAWN_INSET || Math.abs(pk.y - CY) > desk.hh - PICKUP_DESPAWN_INSET) {
        pickups.splice(i, 1);
      }
    }
    for (let i = patches.length - 1; i >= 0; i--) {
      const g = patches[i];
      if (Math.abs(g.x - CX) > desk.hw || Math.abs(g.y - CY) > desk.hh) {
        patches.splice(i, 1);
      }
    }
  }

  function dropGluePatch(p) {
    const mine = patches.filter((g) => g.ownerId === p.id);
    while (mine.length >= GLUE_PATCH_MAX) {
      const oldest = mine.shift();
      const idx = patches.indexOf(oldest);
      if (idx >= 0) patches.splice(idx, 1);
    }
    patches.push({
      id: ++patchSeq,
      ownerId: p.id,
      x: p.x,
      y: p.y,
      age: 0,
      life: GLUE_PATCH_LIFE,
      seed: Math.random() * 10
    });
    playSound('glue');
  }

  function updatePowerTimers(dt) {
    for (let i = patches.length - 1; i >= 0; i--) {
      const g = patches[i];
      g.age += dt;
      if (g.age >= g.life) patches.splice(i, 1);
    }
    for (const p of players) {
      if (!p.alive) continue;
      if (p.buff) {
        p.buffTime -= dt;
        if (p.buffTime <= 0) {
          p.buffTime = 0;
          clearBuff(p, true);
        }
      }
      if (p.tapeGrace > 0) p.tapeGrace = Math.max(0, p.tapeGrace - dt);
      if (p.tapeFlash > 0) p.tapeFlash = Math.max(0, p.tapeFlash - dt);
    }
  }

  // Nearest point inside the desk for Correction Tape. During a shrink, use the
  // smaller target size so the rest of the shrink cannot immediately push the
  // saved eraser back out.
  function tapeBounds() {
    return {
      hw: desk.shrinking ? Math.min(desk.hw, desk.toHw) : desk.hw,
      hh: desk.shrinking ? Math.min(desk.hh, desk.toHh) : desk.hh
    };
  }

  function keepInsideGrace(p) {
    const b = tapeBounds();
    const limX = Math.max(0, b.hw - TAPE_MARGIN);
    const limY = Math.max(0, b.hh - TAPE_MARGIN);
    if (p.x > CX + limX) { p.x = CX + limX; if (p.vx > 0) p.vx = 0; }
    else if (p.x < CX - limX) { p.x = CX - limX; if (p.vx < 0) p.vx = 0; }
    if (p.y > CY + limY) { p.y = CY + limY; if (p.vy > 0) p.vy = 0; }
    else if (p.y < CY - limY) { p.y = CY - limY; if (p.vy < 0) p.vy = 0; }
  }

  function saveWithTape(p) {
    p.tape = 0;
    const b = tapeBounds();
    const limX = Math.max(0, b.hw - TAPE_MARGIN);
    const limY = Math.max(0, b.hh - TAPE_MARGIN);
    const sx = p.x > CX + limX ? 1 : p.x < CX - limX ? -1 : 0;
    const sy = p.y > CY + limY ? 1 : p.y < CY - limY ? -1 : 0;
    p.x = clamp(p.x, CX - limX, CX + limX);
    p.y = clamp(p.y, CY - limY, CY + limY);
    let nx = sx;
    let ny = sy;
    if (!nx && !ny) {
      const dx = p.x - CX;
      const dy = p.y - CY;
      const dl = Math.hypot(dx, dy) || 1;
      nx = dx / dl;
      ny = dy / dl;
    }
    // Cancel outward velocity and add a slight inward nudge.
    if (nx) {
      if (p.vx * nx > 0) p.vx = 0;
      p.vx -= nx * TAPE_NUDGE;
    }
    if (ny) {
      if (p.vy * ny > 0) p.vy = 0;
      p.vy -= ny * TAPE_NUDGE;
    }
    p.dashTime = Math.min(p.dashTime, 0.05);
    p.dashHits.clear();
    p.dashTurbo = false;
    p.tapeGrace = TAPE_GRACE;
    p.tapeFlash = 0.5;
    p.lastHitBy = null;
    p.lastHitTime = -99;
    playSound('tape');
    spawnImpact(p.x, p.y, '#f4f1ff', 8, false);
    floatTexts.push({
      x: clamp(p.x, 96, W - 96),
      y: Math.max(46, p.y - 72),
      text: 'SAVED!',
      color: POWERUPS.tape.color,
      life: 0,
      max: 1.0
    });
    addFeedMessage(
      null,
      null,
      p.isHuman
        ? 'Your Correction Tape snapped you back from the edge!'
        : `${p.name}’s Correction Tape snapped them back from the edge.`,
      POWERUPS.tape.color,
      p.isHuman
    );
  }

  // -------------------------------------------------------------------------
  // Physics
  // -------------------------------------------------------------------------
  function tryDash(p, dir) {
    if (state !== 'playing' || !p || !p.alive || p.dashCharges <= 0) return false;

    let dx = 0;
    let dy = 0;
    if (dir) {
      dx = dir.x;
      dy = dir.y;
    } else if (p.input && Math.hypot(p.input.x, p.input.y) > 0.2) {
      dx = p.input.x;
      dy = p.input.y;
    } else {
      dx = p.faceX;
      dy = p.faceY;
    }

    let len = Math.hypot(dx, dy);
    if (len < 0.001) {
      dx = p.faceX;
      dy = p.faceY;
      len = Math.hypot(dx, dy) || 1;
    }
    dx /= len;
    dy /= len;

    // Turbo Tip is spent on this dash whether or not a Spare Spring charge paid for it.
    const boosted = p.turbo > 0;
    if (boosted) p.turbo = 0;
    const speed = DASH_SPEED * (boosted ? TURBO_SPEED_MUL : 1);

    p.vx = dx * speed;
    p.vy = dy * speed;
    p.dashTime = DASH_TIME;
    p.dashTurbo = boosted;
    p.dashCharges = Math.max(0, p.dashCharges - 1);
    p.dashCooldown = DASH_COOLDOWN;
    p.dashHits.clear();
    p.faceX = dx;
    p.faceY = dy;

    if (p.buff === 'glue') dropGluePatch(p);

    spawnDashDust(p);
    spawnDashDust(p);
    playSound('dash');
    return true;
  }

  function outDistance(p) {
    return Math.max(Math.abs(p.x - CX) - desk.hw, Math.abs(p.y - CY) - desk.hh);
  }

  function updateHumanAuto(p, dt) {
    updateBot(p, dt);
  }

  function pickupWantedByBot(p, pk) {
    if (pk.type === 'turbo' && p.turbo > 0) return false;
    if (pk.type === 'tape' && p.tape > 0) return false;
    if (pk.type === 'spring' && p.buff === 'spring') return false;
    if (pk.type === 'rubber' && p.buff === 'rubber' && p.buffTime > 3.5) return false;
    if (pk.type === 'glue' && p.buff === 'glue' && p.buffTime > 2.5) return false;
    const d = Math.hypot(pk.x - p.x, pk.y - p.y);
    if (d > 430) return false;
    // Do not chase a pickup that will expire before this bot can reach it.
    const remaining = PICKUP_LIFETIME - pk.age;
    if (remaining < Math.max(0, PICKUP_TELEGRAPH - pk.age) + d / 230 + 0.4) return false;
    return true;
  }

  function pickupInSafeArea(pk, safe, p) {
    const margin = p.radius + 24;
    return Math.abs(pk.x - CX) <= safe.hw - margin && Math.abs(pk.y - CY) <= safe.hh - margin;
  }

  // Steer around rival glue patches: if the desired heading would cross a
  // patch (or the bot is standing in one), bend to one side. If neither side
  // stays inside the safe movement area, keep the original heading.
  function steerAroundGlue(p, sx, sy, safe) {
    const sl = Math.hypot(sx, sy);
    if (sl < 0.05) return { x: sx, y: sy };
    const ux = sx / sl;
    const uy = sy / sl;
    const look = 96;
    const limX = safe.hw - p.radius - 18;
    const limY = safe.hh - p.radius - 18;
    for (const g of patches) {
      if (g.ownerId === p.id || g.age >= g.life) continue;
      const gx = g.x - p.x;
      const gy = g.y - p.y;
      const proj = gx * ux + gy * uy;
      if (proj < -GLUE_PATCH_RADIUS || proj > look + GLUE_PATCH_RADIUS) continue;
      const t = clamp(proj, 0, look);
      const cx = p.x + ux * t;
      const cy = p.y + uy * t;
      const d = Math.hypot(g.x - cx, g.y - cy);
      if (d > GLUE_PATCH_RADIUS + p.radius * 0.3) continue;
      const perp = gx * -uy + gy * ux;
      const side = perp >= 0 ? -1 : 1;
      const test = 72;
      const ax = -uy * side;
      const ay = ux * side;
      const ex = p.x + (ux * 0.45 + ax * 0.9) * test;
      const ey = p.y + (uy * 0.45 + ay * 0.9) * test;
      const okA = Math.abs(ex - CX) <= limX && Math.abs(ey - CY) <= limY;
      if (okA) {
        return { x: ux * 0.55 + ax * 1.05, y: uy * 0.55 + ay * 1.05 };
      }
      const ex2 = p.x + (ux * 0.45 - ax * 0.9) * test;
      const ey2 = p.y + (uy * 0.45 - ay * 0.9) * test;
      const okB = Math.abs(ex2 - CX) <= limX && Math.abs(ey2 - CY) <= limY;
      if (okB) {
        return { x: ux * 0.55 - ax * 1.05, y: uy * 0.55 - ay * 1.05 };
      }
    }
    return { x: sx, y: sy };
  }

  function updateBot(p, dt) {
    const safe = getSafeHalf();
    const rx = p.x - CX;
    const ry = p.y - CY;
    let sx = 0;
    let sy = 0;
    let urgency = 0;

    const padX = Math.min(76, safe.hw * 0.42);
    const padY = Math.min(76, safe.hh * 0.42);
    const limX = Math.max(0, safe.hw - padX);
    const limY = Math.max(0, safe.hh - padY);

    const overX = Math.abs(rx) - limX;
    const overY = Math.abs(ry) - limY;
    if (overX > 0) {
      const k = 1.3 + 2.4 * Math.min(1, overX / Math.max(18, padX * 0.75));
      sx -= Math.sign(rx || 1) * k;
      urgency = Math.max(urgency, 1);
    }
    if (overY > 0) {
      const k = 1.3 + 2.4 * Math.min(1, overY / Math.max(18, padY * 0.75));
      sy -= Math.sign(ry || 1) * k;
      urgency = Math.max(urgency, 1);
    }

    const ahead = 0.26;
    const prx = p.x + p.vx * ahead - CX;
    const pry = p.y + p.vy * ahead - CY;
    const hardX = Math.max(0, safe.hw - p.radius - 16);
    const hardY = Math.max(0, safe.hh - p.radius - 16);
    if (Math.abs(prx) > hardX) {
      sx -= Math.sign(prx || 1) * 2.5;
      urgency = Math.max(urgency, 2);
    }
    if (Math.abs(pry) > hardY) {
      sy -= Math.sign(pry || 1) * 2.5;
      urgency = Math.max(urgency, 2);
    }

    // Pick the nearest rival, with a slight preference for rivals nearer the edge.
    let target = null;
    let bestScore = Infinity;
    for (const other of players) {
      if (other === p || !other.alive) continue;
      const d = Math.hypot(other.x - p.x, other.y - p.y);
      const otherEdge = Math.max(Math.abs(other.x - CX) - safe.hw, Math.abs(other.y - CY) - safe.hh);
      const score = d + (otherEdge + 90) * 0.35;
      if (score < bestScore) {
        bestScore = score;
        target = other;
      }
    }

    // Occasional safe pickup diversion, re-evaluated on a timer. It is never
    // allowed to override edge survival (urgency > 0) or leave the safe zone.
    p.aiPickupT -= dt;
    if (p.aiPickupT <= 0) {
      p.aiPickupT = 0.55 + Math.random() * 0.65;
      let chosen = null;
      let bestD = Infinity;
      if (urgency === 0) {
        for (const pk of pickups) {
          if (!pickupWantedByBot(p, pk)) continue;
          if (!pickupInSafeArea(pk, safe, p)) continue;
          const d = Math.hypot(pk.x - p.x, pk.y - p.y);
          if (d < bestD) { bestD = d; chosen = pk; }
        }
      }
      if (chosen && (p.aiPickupId === chosen.id || Math.random() < (bestD < 140 ? 0.9 : 0.55))) {
        p.aiPickupId = chosen.id;
      } else {
        p.aiPickupId = null;
      }
    }
    let chase = p.aiPickupId != null ? pickups.find((pk) => pk.id === p.aiPickupId) : null;
    if (chase && (!pickupWantedByBot(p, chase) || !pickupInSafeArea(chase, safe, p))) {
      chase = null;
      p.aiPickupId = null;
    }

    let dashRequest = null;
    p.aiThink -= dt;

    if (target) {
      const lead = 0.07;
      const tx = target.x + target.vx * lead;
      const ty = target.y + target.vy * lead;
      const dx = tx - p.x;
      const dy = ty - p.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const nx = dx / dist;
      const ny = dy / dist;

      if (dist > 112) {
        sx += nx * 0.88;
        sy += ny * 0.88;
      } else {
        sx += -ny * p.aiOrbit * 0.78 + nx * 0.08;
        sy += nx * p.aiOrbit * 0.78 + ny * 0.08;
      }

      if (dist < p.radius + target.radius + 14) {
        sx -= nx * 0.55;
        sy -= ny * 0.55;
      }

      if (chase && urgency === 0) {
        const cdx = chase.x - p.x;
        const cdy = chase.y - p.y;
        const cd = Math.hypot(cdx, cdy);
        if (cd > 10) {
          const w = dist < 74 ? 0.55 : 0.95;
          sx += (cdx / cd) * w;
          sy += (cdy / cd) * w;
        }
      }

      if (p.dashCharges > 0 && p.aiThink <= 0) {
        p.aiThink = 0.09 + Math.random() * 0.16;
        const reach = 150;
        const endX = p.x + nx * reach;
        const endY = p.y + ny * reach;
        const insideSafe = Math.abs(endX - CX) <= safe.hw - p.radius - 14 && Math.abs(endY - CY) <= safe.hh - p.radius - 14;
        const insideNow = Math.abs(endX - CX) <= desk.hw - p.radius - 14 && Math.abs(endY - CY) <= desk.hh - p.radius - 14;
        const targetEdge = Math.max(Math.abs(target.x - CX) - safe.hw, Math.abs(target.y - CY) - safe.hh);
        const ownEdge = Math.max(Math.abs(p.x - CX) - safe.hw, Math.abs(p.y - CY) - safe.hh);
        if (dist > 46 && dist < 172 && insideSafe && insideNow) {
          const edgeAdvantage = targetEdge > ownEdge + 6;
          const neutralAttack = ownEdge < -34 && targetEdge < 30 && dist < 140;
          if (edgeAdvantage || neutralAttack) {
            let chance = 0.62 * clamp(1.25 - dist / 230, 0.35, 1) * (0.7 + p.aiAggro * 0.75);
            if (!edgeAdvantage) chance *= 0.5;
            // Extra urge when only a few erasers remain so bot-only endgames
            // do not stall in a harmless orbit.
            if (players.filter((q) => q.alive).length <= 3) chance = Math.max(chance, 0.42);
            if (Math.random() < chance) dashRequest = { x: nx, y: ny };
          }
        }
      }
    } else {
      p.aiThink = Math.min(p.aiThink, 0.12);
      sx += (CX - p.x) * 0.012;
      sy += (CY - p.y) * 0.012;
      if (chase && urgency === 0) {
        const cdx = chase.x - p.x;
        const cdy = chase.y - p.y;
        const cd = Math.hypot(cdx, cdy);
        if (cd > 10) {
          sx += (cdx / cd) * 0.95;
          sy += (cdy / cd) * 0.95;
        }
      }
    }

    // A little wobble so bots do not move like robots.
    sx += Math.sin(time * 1.35 + p.seed * 3.1) * 0.16;
    sy += Math.cos(time * 1.12 + p.seed * 2.3) * 0.16;

    // Steer around rival glue patches when a safe alternate path exists.
    if (urgency === 0 && patches.length) {
      const steered = steerAroundGlue(p, sx, sy, safe);
      sx = steered.x;
      sy = steered.y;
    }

    const len = Math.hypot(sx, sy);
    if (len > 1) {
      sx /= len;
      sy /= len;
    }

    if (urgency >= 2) dashRequest = null;

    if (dashRequest && p.dashCharges > 0 && safe.hw > 60 && safe.hh > 45) {
      const dl = Math.hypot(dashRequest.x, dashRequest.y) || 1;
      const ux = dashRequest.x / dl;
      const uy = dashRequest.y / dl;
      const endX = p.x + ux * 150;
      const endY = p.y + uy * 150;
      const insideSafe = Math.abs(endX - CX) <= safe.hw - p.radius - 12 && Math.abs(endY - CY) <= safe.hh - p.radius - 12;
      const insideNow = Math.abs(endX - CX) <= desk.hw - p.radius - 12 && Math.abs(endY - CY) <= desk.hh - p.radius - 12;
      if (insideSafe && insideNow) tryDash(p, { x: ux, y: uy });
    }

    p.input.x = sx;
    p.input.y = sy;
  }

  function resolveCollision(a, b, dt) {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    const rsum = a.radius + b.radius;
    let dist = Math.hypot(dx, dy);
    if (dist >= rsum) return;

    let nx;
    let ny;
    if (dist < 0.0001) {
      // Exactly coincident erasers: pick a fixed axis. (Dividing dx=1 by the
      // clamped distance here used to fling both players far off the desk.)
      nx = 1;
      ny = 0;
      dist = 0.0001;
    } else {
      nx = dx / dist;
      ny = dy / dist;
    }
    const overlap = rsum - dist;

    a.x -= nx * overlap * 0.5;
    a.y -= ny * overlap * 0.5;
    b.x += nx * overlap * 0.5;
    b.y += ny * overlap * 0.5;

    // Endgame pressure: on a fully collapsed desk overlapping erasers are
    // pushed apart until one goes over the edge, so the round can never stall
    // with two erasers stuck on a postage-stamp desk.
    if (desk.shrinkIndex >= FORCE_INDEX) {
      const push = ENDGAME_PUSH * dt;
      a.vx -= nx * push;
      a.vy -= ny * push;
      b.vx += nx * push;
      b.vy += ny * push;
    }

    const rvx = b.vx - a.vx;
    const rvy = b.vy - a.vy;
    const vn = rvx * nx + rvy * ny;
    if (vn >= 0) return;

    const strength = Math.abs(vn);
    const j = -(1 + 1.0) * vn / 2; // equal base masses, restitution 1
    // Big Rubber hits harder (outgoing x1.4) and gets shoved less (incoming x0.75).
    const pushToA = j * b.outMul * a.inMul;
    const pushToB = j * a.outMul * b.inMul;
    a.vx -= pushToA * nx;
    a.vy -= pushToA * ny;
    b.vx += pushToB * nx;
    b.vy += pushToB * ny;

    const aDashing = a.dashTime > 0;
    const bDashing = b.dashTime > 0;

    if (aDashing && !a.dashHits.has(b.id)) {
      a.dashHits.add(b.id);
      const bonus = DASH_BONUS * (a.dashTurbo ? TURBO_BONUS_MUL : 1) * a.outMul * b.inMul;
      b.vx += nx * bonus;
      b.vy += ny * bonus;
      a.vx -= nx * bonus * 0.22;
      a.vy -= ny * bonus * 0.22;
    }
    if (bDashing && !b.dashHits.has(a.id)) {
      b.dashHits.add(a.id);
      const bonus = DASH_BONUS * (b.dashTurbo ? TURBO_BONUS_MUL : 1) * b.outMul * a.inMul;
      a.vx -= nx * bonus;
      a.vy -= ny * bonus;
      b.vx += nx * bonus * 0.22;
      b.vy += ny * bonus * 0.22;
    }

    // Remember who last touched whom, so falls can be credited.
    a.lastHitBy = b.id;
    a.lastHitTime = matchTime;
    b.lastHitBy = a.id;
    b.lastHitTime = matchTime;
    a.flash = 0.18;
    b.flash = 0.18;

    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    const power = strength + (aDashing || bDashing ? 500 : 0);

    if (strength > 65) {
      spawnImpact(midX, midY, aDashing ? a.color : bDashing ? b.color : '#fff7dc', Math.min(10, 3 + Math.floor(strength / 170)), strength > 450);
      shake = Math.max(shake, Math.min(10, 2 + power / 200));
    }
    if ((strength > 85 || aDashing || bDashing) && time - lastBumpSfxTime > 0.055) {
      lastBumpSfxTime = time;
      playSound('bump');
    }
  }

  function updatePlayers(dt) {
    const alive = players.filter((p) => p.alive);

    for (const p of alive) {
      if (p.isHuman) {
        if (debugAutoHuman) updateHumanAuto(p, dt);
        else setHumanInput(p);
      } else if (debugFreezeBots) {
        p.input.x = 0;
        p.input.y = 0;
      } else {
        updateBot(p, dt);
      }

      // Glue Stick: rival patches slow normal movement (owner immune). The
      // slow lingers briefly after leaving and never stacks across patches.
      let onRivalGlue = false;
      for (const g of patches) {
        if (g.ownerId === p.id || g.age >= g.life) continue;
        if (Math.hypot(p.x - g.x, p.y - g.y) <= GLUE_PATCH_RADIUS) { onRivalGlue = true; break; }
      }
      if (onRivalGlue) p.glueSlow = GLUE_LINGER;
      else if (p.glueSlow > 0) p.glueSlow = Math.max(0, p.glueSlow - dt);

      if (p.dashTime > 0) {
        p.dashTime = Math.max(0, p.dashTime - dt);
        const drag = Math.exp(-DASH_DRAG * dt);
        p.vx *= drag;
        p.vy *= drag;
        if (p.dashTime <= 0) p.dashTurbo = false;
      } else {
        const moveMul = (p.buff === 'rubber' ? RUBBER_SLOW_MUL : 1) * (p.glueSlow > 0 ? GLUE_SLOW_MUL : 1);
        p.vx += p.input.x * MOVE_ACCEL * moveMul * dt;
        p.vy += p.input.y * MOVE_ACCEL * moveMul * dt;
        const drag = Math.exp(-MOVE_DRAG * dt);
        p.vx *= drag;
        p.vy *= drag;
      }

      // Dash charges: one cooldown restores one charge at a time.
      if (p.dashCooldown > 0) {
        p.dashCooldown = Math.max(0, p.dashCooldown - dt);
        if (p.dashCooldown <= 0 && p.dashCharges < p.maxDashCharges) {
          p.dashCharges += 1;
          if (p.dashCharges < p.maxDashCharges) p.dashCooldown = DASH_COOLDOWN;
        }
      }
      if (p.dashCharges >= p.maxDashCharges) p.dashCooldown = 0;
      if (p.flash > 0) p.flash = Math.max(0, p.flash - dt);

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.tapeGrace > 0) keepInsideGrace(p);

      const inputLen = Math.hypot(p.input.x, p.input.y);
      if (inputLen > 0.05) {
        p.faceX = p.input.x / inputLen;
        p.faceY = p.input.y / inputLen;
      }

      const speed = Math.hypot(p.vx, p.vy);
      const useVelocity = p.dashTime > 0 || speed > 42;
      const hx = useVelocity ? p.vx : p.faceX;
      const hy = useVelocity ? p.vy : p.faceY;
      const targetAngle = Math.atan2(hy, hx) + Math.PI / 2;
      p.angle = lerpAngle(p.angle, targetAngle, 1 - Math.exp(-12 * dt));

      if (p.dashTime > 0 && Math.random() < dt * 55) spawnDashDust(p);

      if (p.lastHitBy && matchTime - p.lastHitTime > KO_CREDIT_WINDOW) {
        p.lastHitBy = null;
      }
    }

    for (let i = 0; i < alive.length; i++) {
      for (let j = i + 1; j < alive.length; j++) {
        if (alive[i].alive && alive[j].alive) resolveCollision(alive[i], alive[j], dt);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Desk shrinking
  // -------------------------------------------------------------------------
  function getSafeHalf() {
    if (desk.shrinking) {
      return { hw: desk.toHw, hh: desk.toHh, active: true };
    }
    if (desk.shrinkIndex < shrinkTimes.length) {
      const remaining = shrinkTimes[desk.shrinkIndex] - matchTime;
      if (remaining <= SHRINK_WARN + 0.3) {
        const n = desk.shrinkIndex + 1;
        return {
          hw: START_HW * Math.pow(SHRINK_FACTOR, n),
          hh: START_HH * Math.pow(SHRINK_FACTOR, n),
          active: true
        };
      }
    }
    return { hw: desk.hw, hh: desk.hh, active: false };
  }

  function getShrinkPreview() {
    if (desk.shrinking) {
      return { hw: desk.toHw, hh: desk.toHh, mode: 'active' };
    }
    if (desk.shrinkIndex < shrinkTimes.length) {
      const remaining = shrinkTimes[desk.shrinkIndex] - matchTime;
      if (remaining <= SHRINK_WARN) {
        const n = desk.shrinkIndex + 1;
        return {
          hw: START_HW * Math.pow(SHRINK_FACTOR, n),
          hh: START_HH * Math.pow(SHRINK_FACTOR, n),
          mode: 'warn'
        };
      }
    }
    return null;
  }

  function updateDesk(dt) {
    if (desk.shrinkIndex < shrinkTimes.length && !desk.shrinking) {
      const remaining = shrinkTimes[desk.shrinkIndex] - matchTime;
      if (remaining <= SHRINK_WARN && desk.lastWarned !== desk.shrinkIndex) {
        desk.lastWarned = desk.shrinkIndex;
        playSound('warn');
      }
    }

    if (desk.shrinkIndex < shrinkTimes.length && matchTime >= shrinkTimes[desk.shrinkIndex]) {
      const n = desk.shrinkIndex + 1;
      desk.fromHw = desk.hw;
      desk.fromHh = desk.hh;
      desk.toHw = START_HW * Math.pow(SHRINK_FACTOR, n);
      desk.toHh = START_HH * Math.pow(SHRINK_FACTOR, n);
      desk.shrinkIndex = n;
      desk.shrinking = true;
      desk.shrinkT = 0;
      playSound('shrink');
      shake = Math.max(shake, 7);
    }

    if (desk.shrinking) {
      desk.shrinkT += dt;
      const u = clamp(desk.shrinkT / SHRINK_DUR, 0, 1);
      const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      desk.hw = lerp(desk.fromHw, desk.toHw, e);
      desk.hh = lerp(desk.fromHh, desk.toHh, e);
      if (Math.random() < dt * 34) spawnShrinkCrumbs();
      if (u >= 1) {
        desk.shrinking = false;
        desk.shrinkT = 0;
        desk.hw = desk.toHw;
        desk.hh = desk.toHh;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Eliminations & round end
  // -------------------------------------------------------------------------
  function addFeedMessage(victim, attacker, customText = null, customColor = '#ccff00', forceYou = false) {
    if (state === 'lobby') return;
    const el = document.createElement('div');
    el.className = `feed-item${(forceYou || (victim && victim.isHuman)) ? ' you' : ''}`;
    el.style.setProperty('--c', customColor);

    if (customText) {
      el.textContent = customText;
    } else {
      const victimLabel = victim.isHuman
        ? '<b style="--fc:#ccff00">YOU</b>'
        : `<b style="--fc:${victim.color}">${victim.name}</b>`;
      if (attacker) {
        const attackerLabel = attacker.isHuman
          ? '<b style="--fc:#ccff00">You</b>'
          : `<b style="--fc:${attacker.color}">${attacker.name}</b>`;
        el.innerHTML = `${attackerLabel} shoved ${victimLabel} off the desk.`;
      } else {
        el.innerHTML = `${victim.isHuman ? victimLabel : `<b style="--fc:${victim.color}">${victim.name}</b>`} slipped off the shrinking desk.`;
      }
    }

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

  function eliminate(p) {
    if (!p.alive) return;
    stripPlayerPower(p);
    const aliveBefore = players.filter((q) => q.alive).length;
    p.alive = false;
    p.placement = aliveBefore;

    let attacker = null;
    if (p.lastHitBy && matchTime - p.lastHitTime <= 3.5) {
      const found = players.find((q) => q.id === p.lastHitBy);
      if (found && found.alive && found !== p) attacker = found;
    }
    if (attacker) {
      attacker.kos += 1;
      updateChipKO(attacker);
    }

    if (p.chipEl) p.chipEl.classList.add('out');

    const ox0 = (p.x - CX) / Math.max(1, desk.hw);
    const oy0 = (p.y - CY) / Math.max(1, desk.hh);
    const ol = Math.hypot(ox0, oy0) || 1;
    const ox = ox0 / ol;
    const oy = oy0 / ol;

    fallers.push({
      p,
      x: p.x,
      y: p.y,
      vx: p.vx * 0.55 + ox * 230 + rand(-45, 45),
      vy: p.vy * 0.55 + oy * 230 + rand(-45, 45),
      t: 0,
      dur: 0.95,
      rot: 0,
      rotV: (Math.random() < 0.5 ? -1 : 1) * rand(4.5, 8.5),
      baseAngle: p.angle
    });

    spawnImpact(p.x, p.y, p.color, 12, true);
    floatTexts.push({
      x: clamp(p.x, 76, W - 76),
      y: Math.max(46, p.y - 68),
      text: attacker ? 'KO!' : 'ERASED!',
      color: p.color,
      life: 0,
      max: 0.95
    });

    addFeedMessage(p, attacker, null, attacker ? attacker.color : p.color);
    if (p.isHuman) {
      addFeedMessage(null, null, 'You’re out. The desk keeps shrinking — cheer for chaos.', '#ccff00', true);
    }

    shake = Math.max(shake, 9);
    playSound('fall');

    const survivors = players.filter((q) => q.alive);
    if (survivors.length === 1) {
      finishRound(survivors[0]);
    } else if (survivors.length === 0) {
      // Extremely rare safety net: everyone fell in the same tick.
      // The player who was deepest inside the desk before the fall takes it.
      const pool = players.slice().sort((a, b) => (a.placement || 0) - (b.placement || 0));
      const lastOut = pool[0];
      lastOut.alive = true;
      lastOut.placement = 1;
      if (lastOut.chipEl) lastOut.chipEl.classList.remove('out');
      finishRound(lastOut);
    } else {
      updateHud();
    }
  }

  function checkFalls() {
    const aliveNow = players.filter((p) => p.alive);
    if (aliveNow.length <= 1) return;
    // Edge grace keeps a saved player inside the bounds; they cannot fall.
    const fallen = aliveNow.filter((p) => outDistance(p) > EDGE_PAD && !(p.tapeGrace > 0));
    if (!fallen.length) return;
    // The eraser furthest past the edge drops first; if two go together, one
    // always survives as the winner.
    fallen.sort((a, b) => outDistance(b) - outDistance(a));
    for (const p of fallen) {
      if (players.filter((q) => q.alive).length <= 1) break;
      if (!p.alive) continue;
      if (p.tape > 0) {
        // Correction Tape saves the fall: no elimination, KO or placement change.
        saveWithTape(p);
        continue;
      }
      eliminate(p);
      if (state !== 'playing') break;
    }
  }

  function finishRound(w) {
    if (state !== 'playing') return;
    winner = w;
    w.win = true;
    w.placement = 1;
    state = 'finishing';
    finishLeft = FINISH_DELAY;
    finishAnnounced = true;

    // The round is over: clear live pickups, patches, buffs and HUD entries.
    clearPowerEffects();
    updatePowerHud(true);
    updateDashButton();

    floatTexts.push({
      x: clamp(w.x, 96, W - 96),
      y: Math.max(54, w.y - 94),
      text: 'WINNER!',
      color: w.color,
      life: 0,
      max: 1.5
    });

    if (!REDUCED) spawnConfettiCanvas(64);
    shake = Math.max(shake, 7);
    playSound('win');
    updateHud(true);
  }

  function endRound() {
    state = 'roundEnd';
    countdownEl.classList.add('hidden');
    document.body.classList.remove('playing');
    showResult();
  }

  function hideResult() {
    resultOverlay.classList.add('hidden');
    confettiEl.innerHTML = '';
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

  function showResult() {
    const w = winner;
    if (!w) return;
    const humanPlace = human ? human.placement : null;

    resultCard.style.setProperty('--champ', w.color);
    championBadge.style.setProperty('--champ', w.color);
    championImg.src = w.cfg.sprite;
    championImg.alt = `${w.name}, the winning Ink`;

    resultTitle.textContent = w.isHuman ? 'You win!' : `${w.name} wins!`;
    if (w.isHuman) {
      resultSub.textContent = 'You kept your eraser on the desk. The other five are somewhere under the teacher’s desk.';
    } else if (humanPlace) {
      resultSub.textContent = `You finished ${ordinal(humanPlace)}. ${w.name} shoved the competition aside and kept their eraser on the desk.`;
    } else {
      resultSub.textContent = `${w.name} kept their eraser on the desk.`;
    }

    statKos.textContent = String(w.kos);
    statTime.textContent = formatTime(matchTime);
    statPlace.textContent = ordinal(humanPlace || 1);

    const ordered = players.slice().sort((a, b) => (a.placement || 99) - (b.placement || 99));
    placementList.innerHTML = ordered.map((p) => `
      <li class="placement-item${p.placement === 1 ? ' first' : ''}${p.isHuman ? ' you' : ''}" style="--c:${p.color}">
        <span class="placement-rank">${p.placement}</span>
        <img src="${p.cfg.sprite}" alt="">
        <span class="placement-name">${p.name}${p.isHuman ? ' (you)' : ''}</span>
        <span class="placement-ko">★ ${p.kos}</span>
      </li>
    `).join('');

    confettiEl.innerHTML = buildConfettiHTML(w);

    resultOverlay.classList.remove('hidden');
    window.requestAnimationFrame(() => {
      rematchBtn.focus({ preventScroll: true });
    });
  }

  // -------------------------------------------------------------------------
  // HUD
  // -------------------------------------------------------------------------
  function updateHud(force = false) {
    const timeStr = formatTime(matchTime);
    if (force || hudCache.time !== timeStr) {
      hudCache.time = timeStr;
      timeValue.textContent = timeStr;
    }

    const aliveCount = players.filter((p) => p.alive).length;
    const aliveStr = String(aliveCount);
    if (force || hudCache.alive !== aliveStr) {
      hudCache.alive = aliveStr;
      aliveValue.textContent = aliveStr;
    }

    let mode = 'none';
    let label = 'Desk holds';
    let value = '';
    let fill = 0;

    if (desk.shrinking) {
      mode = 'danger';
      label = 'Desk shrinking';
      value = 'Now';
      fill = 1;
    } else if (desk.shrinkIndex < shrinkTimes.length) {
      const idx = desk.shrinkIndex;
      const remaining = Math.max(0, shrinkTimes[idx] - matchTime);
      const prev = idx === 0 ? 0 : shrinkTimes[idx - 1];
      const interval = Math.max(0.001, shrinkTimes[idx] - prev);
      fill = clamp(remaining / interval, 0, 1);
      if (remaining <= SHRINK_WARN) {
        mode = 'warning';
        label = 'Shrink in';
        value = remaining > 0.05 ? `${Math.ceil(remaining)}s` : 'Now';
      } else {
        label = 'Desk holds';
        value = `${Math.ceil(remaining)}s`;
      }
    } else {
      mode = 'danger';
      label = 'Sudden death';
      value = 'Now';
      fill = 1;
    }

    const key = `${mode}|${label}|${value}|${fill.toFixed(2)}`;
    if (force || hudCache.key !== key) {
      hudCache.key = key;
      shrinkLabel.textContent = label;
      shrinkValue.textContent = value;
      shrinkFill.style.width = `${Math.round(fill * 100)}%`;
      shrinkBox.classList.toggle('warning', mode === 'warning');
      shrinkBox.classList.toggle('danger', mode === 'danger');
    }
  }

  function updateDashButton() {
    if (!human) return;
    const maxC = human.maxDashCharges || 1;
    const charges = human.dashCharges || 0;
    const ready = !!human.alive && charges > 0;
    const partial = human.dashCooldown > 0 ? clamp(1 - human.dashCooldown / DASH_COOLDOWN, 0, 1) : 0;
    let frac;
    if (maxC > 1) {
      frac = human.alive ? (Math.min(charges, maxC) + (charges < maxC ? partial : 0)) / maxC : 0;
    } else {
      frac = ready ? 1 : (human.alive ? partial : 0);
    }
    dashBtn.style.setProperty('--ready', String(clamp(frac, 0, 1)));
    dashBtn.classList.toggle('ready', ready);
    const dual = !!human.alive && maxC > 1;
    dashBtn.classList.toggle('dual', dual);
    if (dashPips) {
      const pips = dashPips.children;
      for (let i = 0; i < pips.length; i++) {
        const on = human.alive && i < charges;
        const charging = human.alive && !on && i === charges && human.dashCooldown > 0;
        pips[i].classList.toggle('on', on);
        pips[i].classList.toggle('charge', charging);
        if (charging) pips[i].style.setProperty('--p', String(partial));
        else pips[i].style.removeProperty('--p');
      }
    }
    const label = !human.alive ? 'Dash' : (dual ? `Dash, ${Math.min(charges, maxC)} of ${maxC} charges ready` : 'Dash');
    if (dashBtn.getAttribute('aria-label') !== label) dashBtn.setAttribute('aria-label', label);
  }

  function updatePowerHud(force = false) {
    const p = human;
    const inRound = state === 'playing' || state === 'countdown' || state === 'finishing';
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

  // -------------------------------------------------------------------------
  // Particles & effects
  // -------------------------------------------------------------------------
  function spawnImpact(x, y, color, count = 6, big = false) {
    const palette = [color, '#fff7dc', color, '#ffd84a'];
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU);
      const speed = rand(60, big ? 330 : 220);
      const life = rand(0.3, 0.62);
      particles.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - (big ? 40 : 0),
        g: 180,
        drag: 2.4,
        life: 0,
        max: life,
        size: rand(2.6, big ? 6.4 : 5),
        color: palette[i % palette.length],
        shape: i % 2 === 0 ? 'star' : 'circle',
        rot: rand(0, TAU),
        rotV: rand(-8, 8),
        alpha: 1
      });
    }
  }

  function spawnDashDust(p) {
    const speed = Math.hypot(p.vx, p.vy) || 1;
    const ux = p.vx / speed;
    const uy = p.vy / speed;
    const rad = p.radius || R;
    const sc = p.scale || 1;
    const x = p.x - ux * (rad + 4) + rand(-14, 14);
    const y = p.y + 10 - uy * (rad + 4) + rand(-10, 10);
    particles.push({
      x,
      y,
      vx: -ux * rand(30, 70) + rand(-28, 28),
      vy: -uy * rand(30, 70) + rand(-28, 28),
      g: 0,
      drag: 2.2,
      life: 0,
      max: rand(0.26, 0.48),
      size: rand(4, 8) * sc,
      color: p.color,
      shape: 'circle',
      rot: 0,
      rotV: 0,
      alpha: 0.72
    });
  }

  function spawnShrinkCrumbs() {
    const sides = 4;
    const side = Math.floor(Math.random() * sides);
    let x;
    let y;
    if (side === 0) { x = CX + rand(-desk.hw, desk.hw); y = CY - desk.hh; }
    else if (side === 1) { x = CX + desk.hw; y = CY + rand(-desk.hh, desk.hh); }
    else if (side === 2) { x = CX + rand(-desk.hw, desk.hw); y = CY + desk.hh; }
    else { x = CX - desk.hw; y = CY + rand(-desk.hh, desk.hh); }

    const dx = x - CX;
    const dy = y - CY;
    const dl = Math.hypot(dx, dy) || 1;
    const colors = ['#d9a563', '#b87a3e', '#f3d8a8', '#8f5a2b'];
    particles.push({
      x,
      y,
      vx: (dx / dl) * rand(20, 80) + rand(-30, 30),
      vy: (dy / dl) * rand(20, 80) + rand(-30, 30),
      g: 300,
      drag: 1,
      life: 0,
      max: rand(0.42, 0.75),
      size: rand(3, 6.5),
      color: colors[Math.floor(Math.random() * colors.length)],
      shape: Math.random() < 0.5 ? 'rect' : 'circle',
      rot: rand(0, TAU),
      rotV: rand(-10, 10),
      alpha: 0.95
    });
  }

  function spawnConfettiCanvas(count) {
    const colors = ['#ccff00', '#19e3ff', '#ff8a1f', '#ff5ca8', '#9b6cff', '#ffe14a', '#fff7dc'];
    for (let i = 0; i < count; i++) {
      particles.push({
        x: rand(0, W),
        y: rand(-300, -20),
        vx: rand(-80, 80),
        vy: rand(120, 250),
        g: 70,
        drag: 0.45,
        life: 0,
        max: rand(2.4, 3.8),
        size: rand(6, 11),
        color: colors[i % colors.length],
        shape: 'confetti',
        rot: rand(0, TAU),
        rotV: rand(-11, 11),
        alpha: 1,
        noFade: true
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
  // Drawing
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

    // Faint chalk grid on the board around the desk.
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

    // Vignette.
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

  function drawDesk() {
    const hw = desk.hw;
    const hh = desk.hh;
    const minSide = Math.min(hw, hh);
    const radius = clamp(minSide * 0.14, 8, 34);
    const frame = clamp(minSide * 0.13, 6, 13);

    // Cast shadow under the desk.
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 34;
    ctx.shadowOffsetY = 16;
    ctx.fillStyle = '#3a2210';
    roundRectPath(ctx, CX - hw, CY - hh, hw * 2, hh * 2, radius);
    ctx.fill();
    ctx.restore();

    // Wooden frame.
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

    // Desk top.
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

    // A soft sheen on the laminate.
    const sheen = ctx.createRadialGradient(CX - iw * 0.14, CY - ih * 0.2, 8, CX, CY, Math.max(iw, ih) * 0.68);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
    sheen.addColorStop(0.6, 'rgba(255, 255, 255, 0.04)');
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(ix, iy, iw, ih);

    // Wood grain.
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

    // Faint desk doodles that shrink with the desk.
    const inner = { w: iw, h: ih };
    const scale = clamp(minSide / 252, 0.35, 1);
    drawDeskSticker(0, -0.68, inner, 'text', 'RUB OUT!');
    drawDeskSticker(-0.62, -0.52, inner, 'star', null, 0.9);
    drawDeskSticker(0.62, -0.56, inner, 'bolt', null, 0.85);
    drawDeskSticker(-0.43, 0.7, inner, 'text', 'x + y = ?');
    drawDeskSticker(0.44, 0.69, inner, 'text', 'FINAL BELL');
    drawDeskSticker(0.78, 0.34, inner, 'star', null, 0.65);

    // Center ring.
    ctx.save();
    ctx.strokeStyle = 'rgba(94, 55, 24, 0.09)';
    ctx.lineWidth = clamp(minSide * 0.018, 2, 5);
    ctx.beginPath();
    ctx.arc(CX, CY, Math.min(hw, hh) * 0.37, 0, TAU);
    ctx.stroke();
    ctx.restore();

    // Subtle inner shadow at the top edge.
    const shadowGrad = ctx.createLinearGradient(0, iy, 0, iy + Math.min(26, ih * 0.15));
    shadowGrad.addColorStop(0, 'rgba(74, 41, 15, 0.18)');
    shadowGrad.addColorStop(1, 'rgba(74, 41, 15, 0)');
    ctx.fillStyle = shadowGrad;
    ctx.fillRect(ix, iy, iw, Math.min(26, ih * 0.15));

    ctx.restore();

    // Inner edge line.
    ctx.strokeStyle = 'rgba(88, 50, 21, 0.62)';
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, ix, iy, iw, ih, ir);
    ctx.stroke();

    // Frame label.
    if (hw > 190) {
      ctx.save();
      ctx.font = `700 ${Math.max(8.5, Math.min(10, frame * 0.74))}px "DM Sans", "Trebuchet MS", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255, 239, 210, 0.55)';
      ctx.fillText('SCHOOL PROPERTY  ·  DESK 06  ·  FINAL BELL', CX, CY + hh - frame * 0.5 + 0.5);
      ctx.restore();
    }

    // Shrink warning: dashed outline of the next desk size.
    const preview = getShrinkPreview();
    if (preview) {
      const phw = Math.max(4, preview.hw);
      const phh = Math.max(4, preview.hh);
      const pr = clamp(Math.min(phw, phh) * 0.14, 6, 30);
      const pulse = 0.5 + 0.5 * Math.sin(time * 9);
      ctx.save();
      ctx.fillStyle = preview.mode === 'active' ? 'rgba(255, 107, 87, 0.055)' : 'rgba(255, 138, 31, 0.05)';
      roundRectPath(ctx, CX - phw, CY - phh, phw * 2, phh * 2, pr);
      ctx.fill();
      ctx.setLineDash([14, 10]);
      ctx.lineDashOffset = -time * 34;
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
    // Side extrusion.
    ctx.fillStyle = p.dark;
    roundRectPath(ctx, -33, -23 + 7, 66, 46, 14);
    ctx.fill();

    // Top face.
    const g = ctx.createLinearGradient(0, -24, 0, 23);
    g.addColorStop(0, p.light);
    g.addColorStop(0.5, p.color);
    g.addColorStop(1, p.color);
    ctx.fillStyle = g;
    roundRectPath(ctx, -33, -23, 66, 46, 14);
    ctx.fill();

    // Paper sleeve band.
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

    // Bevel + ink stroke.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.lineWidth = heavy ? 2.6 : 2;
    roundRectPath(ctx, -31.5, -21.5, 63, 43, 13);
    ctx.stroke();
    ctx.strokeStyle = heavy ? 'rgba(11, 13, 12, 0.72)' : 'rgba(11, 13, 12, 0.4)';
    ctx.lineWidth = heavy ? 3.6 : 2;
    roundRectPath(ctx, -33, -23, 66, 46, 14);
    ctx.stroke();
    if (heavy) {
      // Extra weight ring for Big Rubber.
      ctx.strokeStyle = 'rgba(255, 236, 244, 0.55)';
      ctx.lineWidth = 1.8;
      roundRectPath(ctx, -27.5, -17.5, 55, 35, 9);
      ctx.stroke();
    }
    ctx.restore();
  }

  function paintInk(p, x, y, bob, height) {
    const img = p.spriteImg;
    if (img && img.complete && img.naturalWidth > 0) {
      const cw = height * (img.naturalWidth / img.naturalHeight);
      ctx.drawImage(img, x - cw / 2, y - height + bob, cw, height);
      return;
    }
    // Fallback sketch if an image ever fails to load.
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
    const sc = p.scale || 1; // Big Rubber's charge rings wrap the larger eraser
    ctx.save();
    ctx.translate(p.x, p.y + 10);
    ctx.lineCap = 'round';
    if (maxC > 1) {
      // Spare Spring: a second ring around the eraser, one arc per charge.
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
        ctx.lineWidth = (ready ? 4.2 + Math.sin(time * 5 + p.seed) * 0.7 : 4.2) * sc;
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

    if (p.dashTime > 0 && speed > 40) {
      const ux = p.vx / speed;
      const uy = p.vy / speed;
      ctx.save();
      if (p.dashTurbo) {
        // Turbo Tip dash: hot amber/white comet trail, distinct from a normal dash.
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

    // Big Rubber aura.
    if (p.buff === 'rubber') {
      ctx.save();
      const pulse = REDUCED ? 0 : Math.sin(time * 4.5 + p.seed) * 2.2;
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

    // Glue Stick sticky base while the buff is active.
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

    // Drop shadow.
    ctx.save();
    ctx.fillStyle = 'rgba(20, 10, 4, 0.24)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 20, 37 * sc, 14 * sc, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    drawDashRing(p);

    // Correction Tape halo while charged.
    if (p.tape > 0) {
      ctx.save();
      ctx.translate(p.x, p.y + 10);
      ctx.strokeStyle = 'rgba(154, 163, 255, 0.95)';
      ctx.lineWidth = 3.2;
      ctx.setLineDash([9, 6]);
      ctx.lineDashOffset = REDUCED ? 0 : -time * 26;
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

    // Glue-slow sticky tint at the feet.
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

    // Eraser puck.
    ctx.save();
    ctx.translate(p.x, p.y + 10);
    ctx.rotate(p.angle);
    ctx.scale(sc, sc);
    paintEraser(p, p.buff === 'rubber');
    if (p.turbo > 0) {
      // Lit Turbo Tip on the leading edge of the eraser (local -y is forward).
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

    // Ink mascot.
    const bob = Math.sin(time * 3.2 + p.seed) * (REDUCED ? 0.6 : 1.2) + (p.win ? Math.abs(Math.sin(time * 7.5)) * 7 : 0);
    const lean = clamp(p.vx / 1600, -0.16, 0.16) + (p.dashTime > 0 ? clamp(p.vx / 2400, -0.08, 0.08) : 0);
    ctx.save();
    ctx.translate(p.x, p.y + 11);
    ctx.rotate(lean);
    ctx.scale(sc, sc);
    paintInk(p, 0, 0, bob, 86);
    ctx.restore();

    if (p.isHuman) drawYouTag(p.x, p.y + 11 - 86 * sc + bob - 7);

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

  // Glossy glue patches, clipped to the current desk top surface.
  function drawPatches() {
    if (!patches.length) return;
    const minSide = Math.min(desk.hw, desk.hh);
    const frame = clamp(minSide * 0.13, 6, 13);
    const radius = clamp(minSide * 0.14, 8, 34);
    const ix = CX - desk.hw + frame;
    const iy = CY - desk.hh + frame;
    const iw = Math.max(2, (desk.hw - frame) * 2);
    const ih = Math.max(2, (desk.hh - frame) * 2);
    const ir = Math.max(3, radius - frame * 0.55);

    ctx.save();
    roundRectPath(ctx, ix, iy, iw, ih, ir);
    ctx.clip();
    for (const g of patches) {
      const fadeIn = clamp(g.age / 0.12, 0, 1);
      const fadeOut = g.age > g.life - 1 ? clamp((g.life - g.age) / 1, 0, 1) : 1;
      const alpha = Math.min(fadeIn, fadeOut);
      if (alpha <= 0.01) continue;
      const Rr = GLUE_PATCH_RADIUS;
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.globalAlpha = alpha;

      // Puddle body with a slightly wobbly edge.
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

      // Specular streak + gloss highlight.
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

      // Bubbles with tiny highlights.
      for (let i = 0; i < 4; i++) {
        const drift = REDUCED ? 0 : Math.sin(time * 2.1 + i * 1.3 + g.seed) * 0.22;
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

  // Procedural stationery icons for each pickup type.
  function drawPickupIcon(type, x, y, s = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (type === 'turbo') {
      // Lightning bolt.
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
      // Coiled spring: three stacked loops.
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
      // Chunky eraser block.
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
      // Glue stick with a drop.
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
      // Correction tape dispenser: reel body + trailing tape strip.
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

  // Pickups sit on the desk beneath the players: telegraph markers first, then
  // the bobbing stationery plate.
  function drawPickups() {
    for (const pk of pickups) {
      const info = POWERUPS[pk.type];
      const tele = pk.age < PICKUP_TELEGRAPH;
      const remaining = PICKUP_LIFETIME - pk.age;
      ctx.save();
      ctx.translate(pk.x, pk.y);
      if (tele) {
        const u = clamp(pk.age / PICKUP_TELEGRAPH, 0, 1);
        const pulse = REDUCED ? 0.8 : 0.65 + 0.35 * Math.sin(time * 14 + pk.seed);
        ctx.globalAlpha = 0.92;
        ctx.strokeStyle = info.color;
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 5]);
        ctx.lineDashOffset = REDUCED ? 0 : -time * 40;
        ctx.beginPath();
        ctx.arc(0, 0, PICKUP_ICON_R + 8, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        // Inner disc grows until the pickup lands.
        ctx.globalAlpha = 0.5 + 0.35 * pulse;
        ctx.fillStyle = info.color;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(2, (PICKUP_ICON_R - 2) * u), 0, TAU);
        ctx.fill();
        // Landing crosshair ticks.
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
        const blink = remaining < 1.6 && !REDUCED ? 0.65 + 0.35 * Math.sin(time * 16 + pk.seed) : 1;
        ctx.globalAlpha = fade * blink;
        const bob = REDUCED ? 0 : Math.sin(time * 3.1 + pk.seed) * 2.2;
        // Shadow stays on the desk while the plate bobs.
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

    const alive = players.filter((p) => p.alive).sort((a, b) => a.y - b.y);
    for (const p of alive) drawPlayer(p);
    for (const f of fallers) drawFaller(f);

    drawParticles();
    drawFloatTexts();

    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Main loop
  // -------------------------------------------------------------------------
  // One fixed simulation step of the playing state. Shared by the rAF loop and
  // the debug advance() helper so tests can fast-forward deterministically.
  function stepPlaying(dt) {
    time += dt;
    matchTime += dt;

    if (goLeft > 0) {
      goLeft -= dt;
      if (goLeft <= 0) countdownEl.classList.add('hidden');
    }

    updatePowerTimers(dt);
    updatePickupSpawning(dt);
    updatePlayers(dt);
    updatePickups(dt);

    if (state === 'playing') {
      updateDesk(dt);
      prunePickupsToDesk();
      checkFalls();
    }

    if (state === 'playing') {
      updateEffects(dt);
    } else if (state === 'finishing') {
      updateEffects(dt);
    }
  }

  function frame(ts) {
    window.requestAnimationFrame(frame);

    if (!lastTs) lastTs = ts;
    let dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (!(dt > 0)) dt = 0;
    if (dt > 0.033) dt = 0.033;

    if (state === 'lobby' || state === 'roundEnd') return;

    if (state === 'countdown') {
      time += dt;
      countdownLeft -= dt;
      if (countdownLeft <= 0) {
        startPlaying();
      } else {
        const n = Math.ceil(countdownLeft);
        if (n !== lastCount) {
          lastCount = n;
          setCountdownText(String(n), false);
          playSound('beep');
        }
      }
      updateEffects(dt);
      draw();
      return;
    }

    if (state === 'playing') {
      stepPlaying(dt);
      if (state === 'playing') {
        updateHud();
        updateDashButton();
        updatePowerHud();
        draw();
      } else if (state === 'finishing') {
        updateDashButton();
        updatePowerHud(true);
        draw();
      }
      return;
    }

    if (state === 'finishing') {
      time += dt;
      finishLeft -= dt;
      updateEffects(dt);
      draw();
      if (finishLeft <= 0) endRound();
    }
  }

  function setCountdownText(text, isGo) {
    countdownEl.innerHTML = `<span class="${isGo ? 'go' : ''}">${text}</span>`;
  }

  // -------------------------------------------------------------------------
  // Debug hooks (only with ?debug=1 in the URL — used for automated checks)
  // -------------------------------------------------------------------------
  function setupDebug() {
    function snapshot() {
      return {
        state,
        matchTime: +matchTime.toFixed(2),
        selectedId,
        humanId: human ? human.id : null,
        winnerId: winner ? winner.id : null,
        alive: players.filter((p) => p.alive).length,
        nextPickupIn: +Math.max(0, pickupTimer).toFixed(2),
        desk: {
          hw: +desk.hw.toFixed(1),
          hh: +desk.hh.toFixed(1),
          shrinking: desk.shrinking,
          shrinkIndex: desk.shrinkIndex,
          nextShrinkAt: shrinkTimes[desk.shrinkIndex] == null ? null : +shrinkTimes[desk.shrinkIndex].toFixed(2)
        },
        pickups: pickups.map((pk) => ({
          id: pk.id,
          type: pk.type,
          x: +pk.x.toFixed(1),
          y: +pk.y.toFixed(1),
          age: +pk.age.toFixed(2),
          telegraph: pk.age < PICKUP_TELEGRAPH,
          collectible: pk.age >= PICKUP_TELEGRAPH,
          expiresIn: +Math.max(0, PICKUP_LIFETIME - pk.age).toFixed(2)
        })),
        patches: patches.map((g) => ({
          id: g.id,
          ownerId: g.ownerId,
          x: +g.x.toFixed(1),
          y: +g.y.toFixed(1),
          radius: GLUE_PATCH_RADIUS,
          age: +g.age.toFixed(2),
          life: g.life,
          remaining: +Math.max(0, g.life - g.age).toFixed(2)
        })),
        players: players.map((p) => ({
          id: p.id,
          isHuman: p.isHuman,
          alive: p.alive,
          x: +p.x.toFixed(1),
          y: +p.y.toFixed(1),
          vx: +p.vx.toFixed(1),
          vy: +p.vy.toFixed(1),
          dashCooldown: +p.dashCooldown.toFixed(2),
          dashTime: +p.dashTime.toFixed(2),
          dashCharges: p.dashCharges,
          maxDashCharges: p.maxDashCharges,
          dashTurbo: p.dashTurbo,
          turbo: p.turbo,
          tape: p.tape,
          buff: p.buff,
          buffTime: +p.buffTime.toFixed(2),
          radius: +p.radius.toFixed(2),
          scale: +p.scale.toFixed(2),
          outMul: p.outMul,
          inMul: p.inMul,
          glueSlow: +p.glueSlow.toFixed(2),
          tapeGrace: +p.tapeGrace.toFixed(2),
          kos: p.kos,
          placement: p.placement
        }))
      };
    }
    window.__eraserDebug = {
      snapshot,
      start(charId) {
        if (charId && CHARS_BY_ID[charId]) selectCharacter(charId, false);
        startMatch();
      },
      autoHuman(on = true) {
        debugAutoHuman = !!on;
      },
      skipCountdown() {
        if (state === 'countdown') countdownLeft = 0.001;
      },
      rematch() {
        startMatch();
      },
      lobby() {
        returnToLobby();
      },
      spawnPickup(type, x, y) {
        if (!POWERUPS[type]) return null;
        let pk = null;
        if (typeof x === 'number' && typeof y === 'number' && isFinite(x) && isFinite(y)) {
          pk = spawnPickupAt(type, x, y);
        } else {
          pk = trySpawnPickup(type);
        }
        return pk ? { id: pk.id, type: pk.type, x: +pk.x.toFixed(1), y: +pk.y.toFixed(1) } : null;
      },
      grantPower(type, playerId) {
        if (!POWERUPS[type]) return null;
        const p = playerId ? players.find((q) => q.id === playerId) : human;
        if (!p || !p.alive) return null;
        if (type === 'turbo') p.turbo = 1;
        else if (type === 'tape') p.tape = 1;
        else applyTimedBuff(p, type);
        updatePowerHud(true);
        updateDashButton();
        return snapshot();
      },
      setPickupTimer(seconds = 0) {
        pickupTimer = Math.max(0, +seconds || 0);
        return +pickupTimer.toFixed(2);
      },
      placePlayer(playerId, x, y, vx = 0, vy = 0) {
        const p = players.find((q) => q.id === playerId);
        if (!p) return null;
        p.x = +x;
        p.y = +y;
        p.vx = +vx || 0;
        p.vy = +vy || 0;
        p.dashTime = 0;
        p.dashTurbo = false;
        p.dashHits.clear();
        return snapshot();
      },
      rollPickupType() {
        return rollPickupType();
      },
      dash(playerId, dx, dy) {
        const p = playerId ? players.find((q) => q.id === playerId) : human;
        if (!p) return false;
        if (typeof dx === 'number' && typeof dy === 'number') {
          const l = Math.hypot(dx, dy) || 1;
          return tryDash(p, { x: dx / l, y: dy / l });
        }
        return tryDash(p);
      },
      freezeBots(on = true) {
        debugFreezeBots = !!on;
      },
      advance(seconds = 1) {
        let left = Math.max(0, +seconds || 0);
        const step = 1 / 60;
        let guard = 0;
        while (left > 0.0001 && guard < 24000) {
          const dt = Math.min(step, left);
          left -= dt;
          guard++;
          if (state === 'playing') {
            stepPlaying(dt);
            if (state !== 'playing') break;
          } else if (state === 'countdown') {
            countdownLeft -= dt;
            if (countdownLeft <= 0) {
              startPlaying();
            } else {
              updateEffects(dt);
            }
          } else {
            break;
          }
        }
        if (state === 'playing' || state === 'finishing') {
          updateHud();
          updateDashButton();
          updatePowerHud(true);
        }
        return snapshot();
      }
    };
  }

  // -------------------------------------------------------------------------
  // Init
  // -------------------------------------------------------------------------
  function init() {
    if (COARSE) document.body.classList.add('touch');

    buildPicker();
    bindEvents();
    updateSoundBtn();

    let initial = 'lime';
    try {
      const saved = localStorage.getItem('eraserShoveChar');
      if (saved && CHARS_BY_ID[saved]) initial = saved;
    } catch (err) { /* ignore */ }
    selectCharacter(initial, false);

    setupCanvas();
    updateDashButton();

    if (DEBUG) setupDebug();

    window.requestAnimationFrame(frame);

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (state === 'countdown' || state === 'playing' || state === 'finishing') draw();
      }).catch(() => {});
    }
  }

  Promise.all(CHARACTERS.map((c) => loadImage(c.sprite).then((img) => {
    spriteImages[c.id] = img;
  }))).then(init).catch(init);
})();
