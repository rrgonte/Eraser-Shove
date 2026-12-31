/* ==========================================================================
   ERASER SHOVE — shared simulation (browser global + Node CommonJS)
   Pure gameplay: no DOM, canvas, audio, storage or UI code lives here.
   Solo mode (game.js) and the online server (server.js) both drive this module.
   ========================================================================== */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EraserSim = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TAU = Math.PI * 2;
  const W = 1000;
  const H = 640;
  const ASPECT = W / H;
  const CX = 500;
  const CY = 338;

  const STEP = 1 / 60;          // fixed simulation step
  const COUNTDOWN = 3.0;
  const FINISH_DELAY = 1.25;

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

  // Desk pacing: bigger desk + slower shrink keep a normal round around 1:45-1:50.
  const SHRINK_WARN = 2.4;
  const SHRINK_DUR = 1.15;
  const SHRINK_FACTOR = 0.90;
  const SHRINK_START = 13.0;
  const SHRINK_GAP_START = 8.0;
  const SHRINK_GAP_STEP = 0.4;
  const SHRINK_GAP_MIN = 2.0;

  // ---------------------------------------------------------------------------
  // Pickups & power-ups (automatic on contact; no extra controls)
  // ---------------------------------------------------------------------------
  const POWER_TYPES = ['turbo', 'spring', 'rubber', 'glue', 'tape'];
  const POWERUPS = {
    turbo:  { name: 'Turbo Tip',       short: 'TURBO!',        color: '#ffb300', dark: '#7a4a00', blurb: 'Next dash: +30% speed, ×1.5 shove bonus.' },
    spring: { name: 'Spare Spring',    short: 'SPARE SPRING!', color: '#1fb9e6', dark: '#075a73', blurb: 'Two dash charges for 6 seconds.' },
    rubber: { name: 'Big Rubber',      short: 'BIG RUBBER!',   color: '#ff4f8f', dark: '#8c1b4b', blurb: 'Bigger, heavier and slower for 9 seconds.' },
    glue:   { name: 'Glue Stick',      short: 'GLUE STICK!',   color: '#2fae62', dark: '#135c31', blurb: 'Dashes leave sticky patches for 8 seconds.' },
    tape:   { name: 'Correction Tape', short: 'TAPE!',         color: '#6c76ff', dark: '#2e35a8', blurb: 'Saves your next fall.' }
  };
  const PICKUP_WEIGHTS = { turbo: 24, spring: 22, rubber: 20, glue: 22, tape: 12 };
  const PICKUP_DROP_FIRST = 4.0;
  const PICKUP_DROP_MIN = 6.0;
  const PICKUP_DROP_MAX = 7.5;
  const PICKUP_MAX_ACTIVE = 2;
  const PICKUP_LIFETIME = 12;           // total seconds a pickup exists, including the 0.8s telegraph
  const PICKUP_TELEGRAPH = 0.8;
  const PICKUP_COLLECT_PAD = 18;
  const PICKUP_EDGE_MARGIN = 52;
  const PICKUP_MIN_PLAYER_DIST = 70;
  const PICKUP_PLACE_RETRIES = 30;
  const PICKUP_DESPAWN_INSET = 2;
  const PICKUP_TAPE_MIN_SHRINK = 1;
  const PICKUP_ICON_R = 21;

  const TURBO_SPEED_MUL = 1.3;
  const TURBO_BONUS_MUL = 1.5;
  const SPRING_DURATION = 6.0;
  const SPRING_MAX_CHARGES = 2;
  const RUBBER_DURATION = 9.0;
  const RUBBER_SCALE = 1.35;
  const RUBBER_OUT_MUL = 1.4;
  const RUBBER_IN_MUL = 0.75;
  const RUBBER_SLOW_MUL = 0.88;
  const GLUE_DURATION = 8.0;
  const GLUE_PATCH_RADIUS = 46;
  const GLUE_PATCH_LIFE = 6.0;
  const GLUE_PATCH_MAX = 3;
  const GLUE_SLOW_MUL = 0.65;
  const GLUE_LINGER = 1.2;
  const TAPE_GRACE = 0.55;
  const TAPE_MARGIN = 12;
  const TAPE_NUDGE = 150;

  const KO_CREDIT_WINDOW = 3.5;

  const BOT_DASH_REACH = 132;
  const BOT_EDGE_PAD = 10;
  const BOT_DASH_PAD = 8;
  const BOT_SAFE_LOOKAHEAD = 0.3;

  const ENDGAME_PUSH = 300;

  // The six Inks in seat order. Colors mirror CHARACTERS in game.js.
  const INKS = [
    { id: 'lime',   name: 'Lime',   color: '#ccff00', dark: '#8fbf00', light: '#ecff8f' },
    { id: 'cyan',   name: 'Cyan',   color: '#19e3ff', dark: '#0b97ba', light: '#9bf3ff' },
    { id: 'orange', name: 'Orange', color: '#ff8a1f', dark: '#c35a00', light: '#ffc284' },
    { id: 'pink',   name: 'Pink',   color: '#ff5ca8', dark: '#c42b75', light: '#ffb2d4' },
    { id: 'violet', name: 'Violet', color: '#9b6cff', dark: '#6439cc', light: '#d2bcff' },
    { id: 'yellow', name: 'Yellow', color: '#ffe14a', dark: '#bf990c', light: '#fff4ad' }
  ];
  const INK_IDS = INKS.map((c) => c.id);
  const INKS_BY_ID = Object.fromEntries(INKS.map((c) => [c.id, c]));

  const SPAWN_ANGLES = [-Math.PI / 2, -Math.PI / 6, Math.PI / 6, Math.PI / 2, (5 * Math.PI) / 6, (7 * Math.PI) / 6];

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const r1 = (v) => Math.round(v * 10) / 10;
  const r2 = (v) => Math.round(v * 100) / 100;
  const r4 = (v) => Math.round(v * 10000) / 10000;

  function lerpAngle(a, b, t) {
    const d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
    return a + d * t;
  }

  // --- Seeded RNG (mulberry32). Every random choice in the simulation uses it.
  function normalizeSeed(seed) {
    if (typeof seed === 'number' && isFinite(seed)) {
      const n = (Math.floor(seed) >>> 0);
      return n || 0x9e3779b9;
    }
    if (typeof seed === 'string' && seed.length) {
      let h = 2166136261;
      for (let i = 0; i < seed.length; i++) {
        h ^= seed.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return (h >>> 0) || 1;
    }
    return 0x9e3779b9;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function rng() {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // -------------------------------------------------------------------------
  // Desk shrink schedule
  // -------------------------------------------------------------------------
  // First n where two live erasers (centres up to EDGE_PAD past the edge) can
  // no longer both fit without overlapping. With START 446x274 and factor 0.90
  // that is the 28th shrink (~109s), which caps every round.
  function findForceIndex() {
    for (let n = 1; n <= 40; n++) {
      const hw = START_HW * Math.pow(SHRINK_FACTOR, n) + EDGE_PAD;
      const hh = START_HH * Math.pow(SHRINK_FACTOR, n) + EDGE_PAD;
      if (hw * hw + hh * hh < R * R) return n;
    }
    return 40;
  }
  const FORCE_INDEX = findForceIndex();

  function buildShrinkTimes() {
    const times = [];
    let t = SHRINK_START;
    let gap = SHRINK_GAP_START;
    for (let i = 0; i < FORCE_INDEX + 2; i++) {
      times.push(t);
      gap = Math.max(SHRINK_GAP_MIN, gap - SHRINK_GAP_STEP);
      t += gap;
    }
    return times;
  }
  const SHRINK_TIMES = buildShrinkTimes();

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
  // Simulation instance
  // -------------------------------------------------------------------------
  function createSim(options = {}) {
    const sim = {
      seed: normalizeSeed(options.seed),
      rng: mulberry32(normalizeSeed(options.seed)),
      state: 'idle', // idle | countdown | playing | finishing | roundEnd
      time: 0,
      matchTime: 0,
      countdownLeft: 0,
      goLeft: 0,
      finishLeft: 0,
      lastCount: 3,
      desk: createDeskState(),
      shrinkTimes: SHRINK_TIMES,
      players: [],
      pickups: [],
      patches: [],
      pickupSeq: 0,
      patchSeq: 0,
      pickupTimer: PICKUP_DROP_FIRST,
      winner: null,
      events: [],
      debugFreezeBots: false,
      debugAutoHuman: false,
      lastBumpSfxTime: -10
    };

    function rnd(lo, hi) { return lo + sim.rng() * (hi - lo); }
    function emit(ev) {
      // Bound the queue so a frozen/discarded listener can never grow memory.
      if (sim.events.length > 1200) sim.events.splice(0, 200);
      sim.events.push(ev);
    }

    // ---- pickups & power-up helpers --------------------------------------
    function buffDuration(type) {
      if (type === 'spring') return SPRING_DURATION;
      if (type === 'rubber') return RUBBER_DURATION;
      if (type === 'glue') return GLUE_DURATION;
      return 0;
    }

    // End a timed buff and undo its passive stats. `announce` is used for
    // natural expiry (silent when a new buff replaces the old one).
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
      if (announce) emit({ type: 'expire', playerId: p.id, buff: was, x: r1(p.x), y: r1(p.y) });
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

    // End-of-round cleanup: remove every pickup, patch, buff and charge.
    function clearRoundEffects() {
      sim.pickups = [];
      sim.patches = [];
      sim.pickupTimer = PICKUP_DROP_FIRST;
      for (const p of sim.players) stripPlayerPower(p);
    }

    function collectPickup(p, pk) {
      if (pk.type === 'turbo') p.turbo = 1;
      else if (pk.type === 'tape') p.tape = 1;
      else applyTimedBuff(p, pk.type);
      emit({ type: 'pickup', playerId: p.id, pickupType: pk.type, x: r1(pk.x), y: r1(pk.y) });
    }

    // Spawn weights with rerolls: a type already active on the desk, or
    // Correction Tape before the first shrink, is rerolled and eventually skipped.
    function rollPickupType() {
      const active = new Set(sim.pickups.map((pk) => pk.type));
      let total = 0;
      for (const t of POWER_TYPES) total += PICKUP_WEIGHTS[t];
      for (let attempt = 0; attempt < 12; attempt++) {
        let roll = sim.rng() * total;
        let type = POWER_TYPES[POWER_TYPES.length - 1];
        for (const t of POWER_TYPES) {
          roll -= PICKUP_WEIGHTS[t];
          if (roll <= 0) { type = t; break; }
        }
        if (active.has(type)) continue;
        if (type === 'tape' && sim.desk.shrinkIndex < PICKUP_TAPE_MIN_SHRINK) continue;
        return type;
      }
      return null;
    }

    function spawnPickupAt(type, x, y) {
      const pk = { id: ++sim.pickupSeq, type, x, y, age: 0, seed: r4(sim.rng() * 10) };
      sim.pickups.push(pk);
      return pk;
    }

    function trySpawnPickup(forcedType = null) {
      if (!forcedType && sim.pickups.length >= PICKUP_MAX_ACTIVE) return null;
      const safe = getSafeHalf();
      const limX = safe.hw - PICKUP_EDGE_MARGIN;
      const limY = safe.hh - PICKUP_EDGE_MARGIN;
      if (limX < 16 || limY < 16) return null;
      const type = forcedType || rollPickupType();
      if (!type || !POWERUPS[type]) return null;
      for (let i = 0; i < PICKUP_PLACE_RETRIES; i++) {
        const x = CX + rnd(-limX, limX);
        const y = CY + rnd(-limY, limY);
        let ok = true;
        for (const p of sim.players) {
          if (!p.alive) continue;
          if (Math.hypot(p.x - x, p.y - y) < PICKUP_MIN_PLAYER_DIST) { ok = false; break; }
        }
        if (!ok) continue;
        return spawnPickupAt(type, x, y);
      }
      return null;
    }

    function updatePickupSpawning(dt) {
      if (sim.pickups.length >= PICKUP_MAX_ACTIVE) {
        // Keep the cadence steady; a drop that lands while two are waiting is skipped.
        sim.pickupTimer = Math.max(0, sim.pickupTimer - dt);
        if (sim.pickupTimer <= 0) sim.pickupTimer = rnd(PICKUP_DROP_MIN, PICKUP_DROP_MAX);
        return;
      }
      sim.pickupTimer -= dt;
      if (sim.pickupTimer > 0) return;
      trySpawnPickup();
      sim.pickupTimer = rnd(PICKUP_DROP_MIN, PICKUP_DROP_MAX);
    }

    function updatePickups(dt) {
      for (let i = sim.pickups.length - 1; i >= 0; i--) {
        const pk = sim.pickups[i];
        pk.age += dt;
        if (pk.age >= PICKUP_LIFETIME) {
          sim.pickups.splice(i, 1);
          continue;
        }
        if (pk.age < PICKUP_TELEGRAPH) continue;
        for (const p of sim.players) {
          if (!p.alive) continue;
          if (Math.hypot(p.x - pk.x, p.y - pk.y) <= p.radius + PICKUP_COLLECT_PAD) {
            sim.pickups.splice(i, 1);
            collectPickup(p, pk);
            break;
          }
        }
      }
    }

    // Called right after updateDesk so shrink/move cut-offs take effect at once.
    function prunePickupsToDesk() {
      for (let i = sim.pickups.length - 1; i >= 0; i--) {
        const pk = sim.pickups[i];
        if (Math.abs(pk.x - CX) > sim.desk.hw - PICKUP_DESPAWN_INSET || Math.abs(pk.y - CY) > sim.desk.hh - PICKUP_DESPAWN_INSET) {
          sim.pickups.splice(i, 1);
        }
      }
      for (let i = sim.patches.length - 1; i >= 0; i--) {
        const g = sim.patches[i];
        if (Math.abs(g.x - CX) > sim.desk.hw || Math.abs(g.y - CY) > sim.desk.hh) {
          sim.patches.splice(i, 1);
        }
      }
    }

    function dropGluePatch(p) {
      const mine = sim.patches.filter((g) => g.ownerId === p.id);
      while (mine.length >= GLUE_PATCH_MAX) {
        const oldest = mine.shift();
        const idx = sim.patches.indexOf(oldest);
        if (idx >= 0) sim.patches.splice(idx, 1);
      }
      const g = {
        id: ++sim.patchSeq,
        ownerId: p.id,
        x: p.x,
        y: p.y,
        age: 0,
        life: GLUE_PATCH_LIFE,
        seed: r4(sim.rng() * 10)
      };
      sim.patches.push(g);
      emit({ type: 'glue', playerId: p.id, x: r1(p.x), y: r1(p.y), patchId: g.id });
    }

    function updatePowerTimers(dt) {
      for (let i = sim.patches.length - 1; i >= 0; i--) {
        const g = sim.patches[i];
        g.age += dt;
        if (g.age >= g.life) sim.patches.splice(i, 1);
      }
      for (const p of sim.players) {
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
    // smaller target size so the rest of the shrink cannot push the saved eraser out.
    function tapeBounds() {
      return {
        hw: sim.desk.shrinking ? Math.min(sim.desk.hw, sim.desk.toHw) : sim.desk.hw,
        hh: sim.desk.shrinking ? Math.min(sim.desk.hh, sim.desk.toHh) : sim.desk.hh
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
      emit({ type: 'tape', playerId: p.id, x: r1(p.x), y: r1(p.y) });
    }

    // ---- physics ---------------------------------------------------------
    function tryDash(p, dir) {
      if (sim.state !== 'playing' || !p || !p.alive || p.dashCharges <= 0) return false;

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

      // Two dust bursts at the tail, like the original solo client.
      for (let k = 0; k < 2; k++) {
        emit({ type: 'dust', playerId: p.id, x: r1(p.x), y: r1(p.y), ux: r2(dx), uy: r2(dy), color: p.color, radius: r2(p.radius), scale: r2(p.scale) });
      }
      emit({ type: 'dash', playerId: p.id, turbo: boosted, x: r1(p.x), y: r1(p.y) });
      return true;
    }

    function outDistance(p) {
      return Math.max(Math.abs(p.x - CX) - sim.desk.hw, Math.abs(p.y - CY) - sim.desk.hh);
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
      for (const g of sim.patches) {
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
      for (const other of sim.players) {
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
        p.aiPickupT = 0.55 + sim.rng() * 0.65;
        let chosen = null;
        let bestD = Infinity;
        if (urgency === 0) {
          for (const pk of sim.pickups) {
            if (!pickupWantedByBot(p, pk)) continue;
            if (!pickupInSafeArea(pk, safe, p)) continue;
            const d = Math.hypot(pk.x - p.x, pk.y - p.y);
            if (d < bestD) { bestD = d; chosen = pk; }
          }
        }
        if (chosen && (p.aiPickupId === chosen.id || sim.rng() < (bestD < 140 ? 0.9 : 0.55))) {
          p.aiPickupId = chosen.id;
        } else {
          p.aiPickupId = null;
        }
      }
      let chase = p.aiPickupId != null ? sim.pickups.find((pk) => pk.id === p.aiPickupId) : null;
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
          p.aiThink = 0.09 + sim.rng() * 0.16;
          const reach = 150;
          const endX = p.x + nx * reach;
          const endY = p.y + ny * reach;
          const insideSafe = Math.abs(endX - CX) <= safe.hw - p.radius - 14 && Math.abs(endY - CY) <= safe.hh - p.radius - 14;
          const insideNow = Math.abs(endX - CX) <= sim.desk.hw - p.radius - 14 && Math.abs(endY - CY) <= sim.desk.hh - p.radius - 14;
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
              let aliveN = 0;
              for (const q of sim.players) if (q.alive) aliveN++;
              if (aliveN <= 3) chance = Math.max(chance, 0.42);
              if (sim.rng() < chance) dashRequest = { x: nx, y: ny };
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
      sx += Math.sin(sim.time * 1.35 + p.seed * 3.1) * 0.16;
      sy += Math.cos(sim.time * 1.12 + p.seed * 2.3) * 0.16;

      // Steer around rival glue patches when a safe alternate path exists.
      if (urgency === 0 && sim.patches.length) {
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
        const insideNow = Math.abs(endX - CX) <= sim.desk.hw - p.radius - 12 && Math.abs(endY - CY) <= sim.desk.hh - p.radius - 12;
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
        // Exactly coincident erasers: pick a fixed axis.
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
      // pushed apart until one goes over the edge.
      if (sim.desk.shrinkIndex >= FORCE_INDEX) {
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
      a.lastHitTime = sim.matchTime;
      b.lastHitBy = a.id;
      b.lastHitTime = sim.matchTime;
      a.flash = 0.18;
      b.flash = 0.18;

      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const dashAny = aDashing || bDashing;
      const power = strength + (dashAny ? 500 : 0);
      const wantSound = (strength > 85 || dashAny) && sim.time - sim.lastBumpSfxTime > 0.055;
      if (wantSound) sim.lastBumpSfxTime = sim.time;
      if (strength > 65 || wantSound) {
        emit({
          type: 'bump',
          x: r1(midX),
          y: r1(midY),
          strength: r1(strength),
          power: r1(power),
          color: aDashing ? a.color : bDashing ? b.color : '#fff7dc',
          dashes: dashAny,
          big: strength > 450,
          sound: wantSound
        });
      }
    }

    function updatePlayers(dt) {
      const alive = sim.players.filter((p) => p.alive);

      for (const p of alive) {
        if (p.controller === 'human') {
          if (sim.debugAutoHuman) updateBot(p, dt);
          // Otherwise p.input is whatever the client (solo) or server input message set.
        } else if (sim.debugFreezeBots) {
          p.input.x = 0;
          p.input.y = 0;
        } else {
          updateBot(p, dt);
        }

        // Glue Stick: rival patches slow normal movement (owner immune). The
        // slow lingers briefly after leaving and never stacks across patches.
        let onRivalGlue = false;
        for (const g of sim.patches) {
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

        if (p.dashTime > 0 && sim.rng() < dt * 55) {
          const sp = speed || 1;
          emit({ type: 'dust', playerId: p.id, x: r1(p.x), y: r1(p.y), ux: r2(p.vx / sp), uy: r2(p.vy / sp), color: p.color, radius: r2(p.radius), scale: r2(p.scale) });
        }

        if (p.lastHitBy && sim.matchTime - p.lastHitTime > KO_CREDIT_WINDOW) {
          p.lastHitBy = null;
        }
      }

      for (let i = 0; i < alive.length; i++) {
        for (let j = i + 1; j < alive.length; j++) {
          if (alive[i].alive && alive[j].alive) resolveCollision(alive[i], alive[j], dt);
        }
      }
    }

    // ---- desk shrinking ----------------------------------------------------
    function getSafeHalf() {
      if (sim.desk.shrinking) {
        return { hw: sim.desk.toHw, hh: sim.desk.toHh, active: true };
      }
      if (sim.desk.shrinkIndex < sim.shrinkTimes.length) {
        const remaining = sim.shrinkTimes[sim.desk.shrinkIndex] - sim.matchTime;
        if (remaining <= SHRINK_WARN + 0.3) {
          const n = sim.desk.shrinkIndex + 1;
          const z = deskSizeFor(n);
          return { hw: z.hw, hh: z.hh, active: true };
        }
      }
      return { hw: sim.desk.hw, hh: sim.desk.hh, active: false };
    }

    function updateDesk(dt) {
      const desk = sim.desk;
      if (desk.shrinkIndex < sim.shrinkTimes.length && !desk.shrinking) {
        const remaining = sim.shrinkTimes[desk.shrinkIndex] - sim.matchTime;
        if (remaining <= SHRINK_WARN && desk.lastWarned !== desk.shrinkIndex) {
          desk.lastWarned = desk.shrinkIndex;
          emit({ type: 'warn', index: desk.shrinkIndex });
        }
      }

      if (desk.shrinkIndex < sim.shrinkTimes.length && sim.matchTime >= sim.shrinkTimes[desk.shrinkIndex]) {
        const n = desk.shrinkIndex + 1;
        const z = deskSizeFor(n);
        desk.fromHw = desk.hw;
        desk.fromHh = desk.hh;
        desk.toHw = z.hw;
        desk.toHh = z.hh;
        desk.shrinkIndex = n;
        desk.shrinking = true;
        desk.shrinkT = 0;
        emit({ type: 'shrink', index: n });
      }

      if (desk.shrinking) {
        desk.shrinkT += dt;
        const u = clamp(desk.shrinkT / SHRINK_DUR, 0, 1);
        const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        desk.hw = lerp(desk.fromHw, desk.toHw, e);
        desk.hh = lerp(desk.fromHh, desk.toHh, e);
        if (u >= 1) {
          desk.shrinking = false;
          desk.shrinkT = 0;
          desk.hw = desk.toHw;
          desk.hh = desk.toHh;
        }
      }
    }

    // ---- eliminations & round end -----------------------------------------
    function finishRound(w) {
      if (sim.state !== 'playing') return;
      sim.winner = w;
      w.win = true;
      w.placement = 1;
      sim.state = 'finishing';
      sim.finishLeft = FINISH_DELAY;
      // The round is over: clear live pickups, patches, buffs and charges.
      clearRoundEffects();
      emit({ type: 'finish', winnerId: w.id, x: r1(w.x), y: r1(w.y), name: w.name, color: w.color });
    }

    function eliminate(p) {
      if (!p.alive) return;
      stripPlayerPower(p);
      const aliveBefore = sim.players.filter((q) => q.alive).length;
      p.alive = false;
      p.placement = aliveBefore;

      let attacker = null;
      if (p.lastHitBy && sim.matchTime - p.lastHitTime <= KO_CREDIT_WINDOW) {
        const found = sim.players.find((q) => q.id === p.lastHitBy);
        if (found && found.alive && found !== p) attacker = found;
      }
      if (attacker) attacker.kos += 1;

      emit({
        type: 'eliminate',
        playerId: p.id,
        byId: attacker ? attacker.id : null,
        placement: p.placement,
        x: r1(p.x),
        y: r1(p.y),
        name: p.name,
        color: p.color
      });

      const survivors = sim.players.filter((q) => q.alive);
      if (survivors.length === 1) {
        finishRound(survivors[0]);
      } else if (survivors.length === 0) {
        // Extremely rare safety net: everyone fell in the same tick.
        const pool = sim.players.slice().sort((a, b) => (a.placement || 0) - (b.placement || 0));
        const lastOut = pool[0];
        lastOut.alive = true;
        lastOut.placement = 1;
        finishRound(lastOut);
      }
    }

    function checkFalls() {
      const aliveNow = sim.players.filter((p) => p.alive);
      if (aliveNow.length <= 1) return;
      // Edge grace keeps a saved player inside the bounds; they cannot fall.
      const fallen = aliveNow.filter((p) => outDistance(p) > EDGE_PAD && !(p.tapeGrace > 0));
      if (!fallen.length) return;
      // The eraser furthest past the edge drops first; if two go together, one
      // always survives.
      fallen.sort((a, b) => outDistance(b) - outDistance(a));
      for (const p of fallen) {
        if (sim.players.filter((q) => q.alive).length <= 1) break;
        if (!p.alive) continue;
        if (p.tape > 0) {
          // Correction Tape saves the fall: no elimination, KO or placement change.
          saveWithTape(p);
          continue;
        }
        eliminate(p);
        if (sim.state !== 'playing') break;
      }
    }

    // ---- state machine -----------------------------------------------------
    function enterPlaying() {
      sim.state = 'playing';
      sim.matchTime = 0;
      sim.goLeft = 0.5;
      emit({ type: 'go' });
    }

    function stepPlaying(dt) {
      sim.matchTime += dt;
      if (sim.goLeft > 0) sim.goLeft = Math.max(0, sim.goLeft - dt);

      updatePowerTimers(dt);
      updatePickupSpawning(dt);
      updatePlayers(dt);
      updatePickups(dt);

      if (sim.state === 'playing') {
        updateDesk(dt);
        prunePickupsToDesk();
        checkFalls();
      }
    }

    function tick(dt) {
      if (sim.state === 'idle' || sim.state === 'roundEnd') return;
      sim.time += dt;
      if (sim.state === 'countdown') {
        sim.countdownLeft -= dt;
        if (sim.countdownLeft <= 0) {
          sim.countdownLeft = 0;
          enterPlaying();
        } else {
          const n = Math.ceil(sim.countdownLeft);
          if (n !== sim.lastCount) {
            sim.lastCount = n;
            emit({ type: 'count', n });
          }
        }
        return;
      }
      if (sim.state === 'playing') {
        stepPlaying(dt);
        return;
      }
      if (sim.state === 'finishing') {
        sim.finishLeft -= dt;
        if (sim.finishLeft <= 0) {
          sim.finishLeft = 0;
          sim.state = 'roundEnd';
          emit({ type: 'roundEnd' });
        }
      }
    }

    let acc = 0;
    // Fixed 60 Hz accumulator for callers that only have wall-clock deltas.
    function advance(dt) {
      if (!(dt > 0)) return 0;
      acc += Math.min(dt, 0.25);
      let steps = 0;
      while (acc >= STEP && steps < 15) {
        tick(STEP);
        acc -= STEP;
        steps++;
      }
      return steps;
    }

    // ---- debug / test mutators (never wired to network controls) ----------
    function debugAdvance(seconds, opts = {}) {
      let left = Math.max(0, Number(seconds) || 0);
      const throughFinishing = !!opts.throughFinishing;
      let guard = 0;
      while (left > 0.0001 && guard < 60000) {
        const dt = Math.min(STEP, left);
        left -= dt;
        guard++;
        if (sim.state === 'idle' || sim.state === 'roundEnd') break;
        if (sim.state === 'finishing' && !throughFinishing) break;
        tick(dt);
        if (sim.state === 'finishing' && !throughFinishing) break;
        if (sim.state === 'roundEnd' && !throughFinishing) break;
      }
      return snapshot();
    }

    // ---- players / match setup --------------------------------------------
    function createPlayer(ink, index, isHuman) {
      const angle = SPAWN_ANGLES[index];
      const x = CX + 235 * Math.cos(angle);
      const y = CY + 140 * Math.sin(angle);
      const fx = CX - x;
      const fy = CY - y;
      const fl = Math.hypot(fx, fy) || 1;
      const rr = sim.rng;
      return {
        id: ink.id,
        name: ink.name,
        color: ink.color,
        dark: ink.dark,
        light: ink.light,
        controller: isHuman ? 'human' : 'bot',
        seed: rr() * 10,
        x,
        y,
        vx: 0,
        vy: 0,
        angle: Math.atan2(fy, fx) + Math.PI / 2,
        faceX: fx / fl,
        faceY: fy / fl,
        input: { x: 0, y: 0 },
        dashCooldown: isHuman ? 0 : 0.65 + rr() * 0.65,
        dashTime: 0,
        dashHits: new Set(),
        lastDashSeq: 0,
        alive: true,
        placement: null,
        kos: 0,
        lastHitBy: null,
        lastHitTime: -99,
        flash: 0,
        win: false,
        aiAggro: 0.38 + rr() * 0.4,
        aiOrbit: rr() < 0.5 ? -1 : 1,
        aiStandoff: 16 + rr() * 18,
        aiThink: 0.12 + rr() * 0.3,
        aiBrake: false,
        aiBrakeT: 0,
        // Power-up state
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
        aiPickupT: 0.4 + rr() * 0.9
      };
    }

    sim.startMatch = function startMatch(opts = {}) {
      if (opts.seed != null) {
        sim.seed = normalizeSeed(opts.seed);
        sim.rng = mulberry32(sim.seed);
      }
      const humans = new Set(Array.isArray(opts.humans) ? opts.humans : (opts.humans ? [opts.humans] : ['lime']));
      sim.state = 'countdown';
      sim.time = 0;
      sim.matchTime = 0;
      sim.countdownLeft = opts.countdown != null ? Number(opts.countdown) : COUNTDOWN;
      sim.goLeft = 0;
      sim.finishLeft = 0;
      sim.lastCount = Math.ceil(sim.countdownLeft);
      sim.desk = createDeskState();
      sim.pickups = [];
      sim.patches = [];
      sim.pickupTimer = PICKUP_DROP_FIRST;
      sim.winner = null;
      sim.events = [];
      sim.lastBumpSfxTime = -10;
      sim.debugFreezeBots = false;
      sim.debugAutoHuman = false;
      sim.players = INKS.map((ink, i) => createPlayer(ink, i, humans.has(ink.id)));
      acc = 0;
      return sim;
    };

    sim.drainEvents = function drainEvents() {
      return sim.events.splice(0, sim.events.length);
    };

    // Online: convert a disconnected human's seat into a bot mid-match.
    sim.setController = function setController(playerId, controller) {
      const p = sim.players.find((q) => q.id === playerId);
      if (!p) return false;
      p.controller = controller === 'human' ? 'human' : 'bot';
      p.input.x = 0;
      p.input.y = 0;
      if (p.controller === 'bot') {
        p.aiThink = 0.15 + sim.rng() * 0.2;
        p.aiPickupT = 0.3 + sim.rng() * 0.5;
      }
      return true;
    };

    sim.setAutoHuman = function setAutoHuman(on) {
      sim.debugAutoHuman = !!on;
    };

    sim.setFreezeBots = function setFreezeBots(on) {
      sim.debugFreezeBots = !!on;
    };

    // Solo / debug: set a human player's movement input directly.
    sim.setHumanInput = function setHumanInput(playerId, x, y) {
      const p = sim.players.find((q) => q.id === playerId);
      if (!p || p.controller !== 'human' || !p.alive) return false;
      if (sim.state !== 'playing') return false;
      let ix = Number(x) || 0;
      let iy = Number(y) || 0;
      ix = clamp(ix, -1, 1);
      iy = clamp(iy, -1, 1);
      const l = Math.hypot(ix, iy);
      if (l > 1) { ix /= l; iy /= l; }
      p.input.x = ix;
      p.input.y = iy;
      return true;
    };

    // Online: movement vector + monotonic dash sequence from a human client.
    // Inputs during countdown/finishing/roundEnd are ignored. A dash sequence is
    // consumed once (duplicate or stale requests are ignored) and only fires when
    // the player actually has a charge, so at most one dash per cooldown/charge.
    sim.applyInput = function applyInput(playerId, msg) {
      const p = sim.players.find((q) => q.id === playerId);
      if (!p || p.controller !== 'human' || !p.alive || !msg) return false;
      if (sim.state !== 'playing') return false;
      if (msg.x !== undefined || msg.y !== undefined) {
        sim.setHumanInput(playerId, msg.x, msg.y);
      }
      const ds = Number(msg.dashSeq);
      if (Number.isFinite(ds)) {
        const seq = Math.max(0, Math.floor(ds));
        if (seq > p.lastDashSeq) {
          p.lastDashSeq = seq;
          tryDash(p);
        }
      }
      return true;
    };

    sim.humanDash = function humanDash(playerId, dir) {
      const p = sim.players.find((q) => q.id === playerId);
      if (!p || p.controller !== 'human') return false;
      return tryDash(p, dir);
    };

    // ---- snapshot ----------------------------------------------------------
    // Pure, serializable view of everything clients need to render.
    function snapshot() {
      const desk = sim.desk;
      const nextN = desk.shrinkIndex < sim.shrinkTimes.length ? desk.shrinkIndex + 1 : desk.shrinkIndex;
      const nextSize = deskSizeFor(nextN);
      let alive = 0;
      const players = sim.players.map((p) => {
        if (p.alive) alive++;
        return {
          id: p.id,
          name: p.name,
          color: p.color,
          dark: p.dark,
          light: p.light,
          controller: p.controller,
          alive: p.alive,
          x: r1(p.x),
          y: r1(p.y),
          vx: r1(p.vx),
          vy: r1(p.vy),
          angle: r4(p.angle),
          faceX: r4(p.faceX),
          faceY: r4(p.faceY),
          dashCooldown: r2(p.dashCooldown),
          dashTime: r2(p.dashTime),
          dashCharges: p.dashCharges,
          maxDashCharges: p.maxDashCharges,
          dashTurbo: p.dashTurbo,
          turbo: p.turbo,
          tape: p.tape,
          buff: p.buff,
          buffTime: r2(p.buffTime),
          radius: r2(p.radius),
          scale: r2(p.scale),
          outMul: p.outMul,
          inMul: p.inMul,
          glueSlow: r2(p.glueSlow),
          tapeGrace: r2(p.tapeGrace),
          tapeFlash: r2(p.tapeFlash),
          flash: r2(p.flash),
          kos: p.kos,
          placement: p.placement,
          win: p.win,
          seed: r2(p.seed)
        };
      });
      const winnerId = sim.winner ? sim.winner.id : null;
      return {
        v: 1,
        state: sim.state,
        time: Math.round(sim.time * 1000) / 1000,
        matchTime: r2(sim.matchTime),
        countdownLeft: r2(Math.max(0, sim.countdownLeft)),
        countdown: sim.state === 'countdown' ? r2(Math.max(0, sim.countdownLeft)) : 0,
        goLeft: r2(Math.max(0, sim.goLeft)),
        finishLeft: r2(Math.max(0, sim.finishLeft)),
        winnerId,
        winner: winnerId,
        placements: sim.players.map((p) => p.placement),
        alive,
        nextPickupIn: r2(Math.max(0, sim.pickupTimer)),
        desk: {
          hw: r1(desk.hw),
          hh: r1(desk.hh),
          shrinking: desk.shrinking,
          shrinkIndex: desk.shrinkIndex,
          nextShrinkAt: sim.shrinkTimes[desk.shrinkIndex] == null ? null : r2(sim.shrinkTimes[desk.shrinkIndex]),
          toHw: r1(desk.shrinking ? desk.toHw : desk.hw),
          toHh: r1(desk.shrinking ? desk.toHh : desk.hh),
          nextHw: r1(nextSize.hw),
          nextHh: r1(nextSize.hh)
        },
        pickups: sim.pickups.map((pk) => ({
          id: pk.id,
          type: pk.type,
          x: r1(pk.x),
          y: r1(pk.y),
          age: r2(pk.age),
          seed: pk.seed,
          telegraph: pk.age < PICKUP_TELEGRAPH,
          collectible: pk.age >= PICKUP_TELEGRAPH,
          expiresIn: r2(Math.max(0, PICKUP_LIFETIME - pk.age))
        })),
        patches: sim.patches.map((g) => ({
          id: g.id,
          ownerId: g.ownerId,
          x: r1(g.x),
          y: r1(g.y),
          radius: GLUE_PATCH_RADIUS,
          age: r2(g.age),
          life: g.life,
          seed: g.seed,
          remaining: r2(Math.max(0, g.life - g.age))
        })),
        players
      };
    }

    sim.snapshot = snapshot;

    // ---- debug mutators (solo debug hooks + server test hooks only) -------
    sim.debugGrantPower = function debugGrantPower(playerId, type) {
      const p = sim.players.find((q) => q.id === playerId);
      if (!p || !p.alive || !POWERUPS[type]) return false;
      if (type === 'turbo') p.turbo = 1;
      else if (type === 'tape') p.tape = 1;
      else applyTimedBuff(p, type);
      return true;
    };

    sim.debugSpawnPickup = function debugSpawnPickup(type, x, y) {
      if (!POWERUPS[type]) return null;
      let pk = null;
      if (typeof x === 'number' && typeof y === 'number' && isFinite(x) && isFinite(y)) {
        pk = spawnPickupAt(type, x, y);
      } else {
        pk = trySpawnPickup(type);
      }
      return pk ? { id: pk.id, type: pk.type, x: r1(pk.x), y: r1(pk.y) } : null;
    };

    sim.debugRollPickupType = function debugRollPickupType() {
      return rollPickupType();
    };

    sim.debugSetPickupTimer = function debugSetPickupTimer(seconds) {
      sim.pickupTimer = Math.max(0, Number(seconds) || 0);
      return sim.pickupTimer;
    };

    sim.debugPlacePlayer = function debugPlacePlayer(playerId, x, y, vx = 0, vy = 0) {
      const p = sim.players.find((q) => q.id === playerId);
      if (!p) return false;
      p.x = Number(x);
      p.y = Number(y);
      p.vx = Number(vx) || 0;
      p.vy = Number(vy) || 0;
      p.dashTime = 0;
      p.dashTurbo = false;
      p.dashHits.clear();
      return true;
    };

    sim.debugDash = function debugDash(playerId, dx, dy) {
      const p = sim.players.find((q) => q.id === playerId);
      if (!p) return false;
      if (typeof dx === 'number' && typeof dy === 'number') {
        const l = Math.hypot(dx, dy) || 1;
        return tryDash(p, { x: dx / l, y: dy / l });
      }
      return tryDash(p);
    };

    sim.debugSkipCountdown = function debugSkipCountdown() {
      if (sim.state === 'countdown') sim.countdownLeft = 0.001;
    };

    sim.tick = tick;
    sim.advance = advance;
    sim.debugAdvance = debugAdvance;

    return sim;
  }

  return {
    createSim,
    normalizeSeed,
    mulberry32,
    deskSizeFor,
    buildShrinkTimes,
    INKS,
    INK_IDS,
    INKS_BY_ID,
    POWER_TYPES,
    POWERUPS,
    PICKUP_WEIGHTS,
    TAU, W, H, ASPECT, CX, CY,
    STEP, COUNTDOWN, FINISH_DELAY,
    START_HW, START_HH, R, EDGE_PAD,
    MOVE_ACCEL, MOVE_DRAG, DASH_SPEED, DASH_TIME, DASH_DRAG, DASH_BONUS, DASH_COOLDOWN,
    SHRINK_WARN, SHRINK_DUR, SHRINK_FACTOR, SHRINK_START, SHRINK_GAP_START, SHRINK_GAP_STEP, SHRINK_GAP_MIN,
    FORCE_INDEX, SHRINK_TIMES,
    PICKUP_DROP_FIRST, PICKUP_DROP_MIN, PICKUP_DROP_MAX, PICKUP_MAX_ACTIVE, PICKUP_LIFETIME,
    PICKUP_TELEGRAPH, PICKUP_COLLECT_PAD, PICKUP_EDGE_MARGIN, PICKUP_MIN_PLAYER_DIST,
    PICKUP_PLACE_RETRIES, PICKUP_DESPAWN_INSET, PICKUP_TAPE_MIN_SHRINK, PICKUP_ICON_R,
    TURBO_SPEED_MUL, TURBO_BONUS_MUL, SPRING_DURATION, SPRING_MAX_CHARGES,
    RUBBER_DURATION, RUBBER_SCALE, RUBBER_OUT_MUL, RUBBER_IN_MUL, RUBBER_SLOW_MUL,
    GLUE_DURATION, GLUE_PATCH_RADIUS, GLUE_PATCH_LIFE, GLUE_PATCH_MAX, GLUE_SLOW_MUL, GLUE_LINGER,
    TAPE_GRACE, TAPE_MARGIN, TAPE_NUDGE,
    KO_CREDIT_WINDOW, ENDGAME_PUSH
  };
});
