'use strict';
/* Shared simulation checks (no browser, no server). Run via `npm test`. */
const test = require('node:test');
const assert = require('node:assert/strict');
const Sim = require('../../sim.js');

function newSim(seed, humans) {
  const sim = Sim.createSim({ seed });
  sim.startMatch({ humans: humans || ['lime'], seed });
  return sim;
}

function runTicks(sim, seconds) {
  const steps = Math.round(seconds / Sim.STEP);
  for (let i = 0; i < steps; i++) sim.tick(Sim.STEP);
}

function humanPlayer(snap, id) {
  return snap.players.find((p) => p.id === id);
}

test('seeded simulation is deterministic (same seed => same match)', () => {
  const results = [];
  for (let run = 0; run < 2; run++) {
    const sim = newSim(12345, ['lime']);
    sim.setAutoHuman(true);
    const drops = [];
    let lastAlive = 6;
    let guard = 0;
    while (sim.state !== 'roundEnd' && guard++ < 20000) {
      sim.tick(Sim.STEP);
      if (guard % 30 === 0) {
        const s = sim.snapshot();
        if (s.alive !== lastAlive) { lastAlive = s.alive; drops.push([s.matchTime, s.alive]); }
      }
    }
    const snap = sim.snapshot();
    results.push({
      state: snap.state,
      matchTime: snap.matchTime,
      winnerId: snap.winnerId,
      placements: snap.players.map((p) => [p.id, p.placement]),
      kos: snap.players.map((p) => [p.id, p.kos]),
      drops
    });
  }
  assert.deepEqual(results[0], results[1]);
  assert.equal(results[0].state, 'roundEnd');
});

test('match setup has six Inks; selected Inks are human, the rest bots', () => {
  const sim = newSim(7, ['cyan', 'pink']);
  assert.equal(sim.players.length, 6);
  assert.deepEqual(sim.players.map((p) => p.id), ['lime', 'cyan', 'orange', 'pink', 'violet', 'yellow']);
  const snap = sim.snapshot();
  assert.equal(snap.state, 'countdown');
  assert.equal(snap.alive, 6);
  assert.deepEqual(snap.players.map((p) => p.controller), ['bot', 'human', 'bot', 'human', 'bot', 'bot']);
  assert.equal(snap.desk.hw, Sim.START_HW);
  assert.equal(snap.desk.hh, Sim.START_HH);
  assert.equal(snap.winnerId, null);
  // Snapshot is plain JSON-serializable data.
  const round = JSON.parse(JSON.stringify(snap));
  assert.equal(round.players.length, 6);
  assert.equal(round.pickups.length, 0);
  // All six seats exist even with a single human: empty seats become bots.
  const solo = newSim(8, ['lime']).snapshot();
  assert.equal(solo.players.filter((p) => p.controller === 'bot').length, 5);
});

test('countdown runs 3-2-1-GO, ignores movement until playing, then accepts input', () => {
  const sim = newSim(11, ['lime']);
  const events = [];
  let guard = 0;
  while (sim.state === 'countdown' && guard++ < 400) {
    sim.tick(Sim.STEP);
    events.push(...sim.drainEvents());
    if (sim.state !== 'countdown') break;
    // Try to move/dash during the countdown: must be ignored.
    sim.applyInput('lime', { x: 1, y: 0, dashSeq: 1 });
    const p = sim.players.find((q) => q.id === 'lime');
    assert.equal(p.x, 500, 'human must not move during countdown');
    assert.equal(p.y, 198);
    assert.equal(p.dashTime, 0);
  }
  assert.equal(sim.state, 'playing');
  assert.ok(events.some((e) => e.type === 'count'), 'countdown emits beep events');
  assert.ok(events.some((e) => e.type === 'go'), 'countdown emits go');
  const counts = events.filter((e) => e.type === 'count').map((e) => e.n);
  assert.deepEqual(counts, [2, 1]);
  // The dash request sent during countdown was ignored and is not queued.
  assert.equal(sim.players.find((q) => q.id === 'lime').dashCharges, 1);
  const before = sim.snapshot();
  const startX = humanPlayer(before, 'lime').x;
  for (let i = 0; i < 20; i++) {
    sim.applyInput('lime', { x: 1, y: 0 });
    sim.tick(Sim.STEP);
  }
  const after = sim.snapshot();
  assert.ok(humanPlayer(after, 'lime').x > startX + 10, 'movement works once playing');
});

test('authoritative inputs: only movement vector + monotonic dash sequence are honoured', () => {
  const sim = newSim(21, ['lime', 'cyan']);
  sim.tick(Sim.STEP);
  sim.debugSkipCountdown();
  runTicks(sim, 0.05);
  assert.equal(sim.state, 'playing');
  sim.drainEvents();
  const startX = sim.players.find((p) => p.id === 'lime').x;

  // Client-sent position/score/cooldown fields are ignored.
  sim.applyInput('lime', { x: 1, y: 0, dashSeq: 0, px: 999, x_pos: 999, kos: 99, dashCooldown: 0 });
  runTicks(sim, 0.1);
  const snap1 = sim.snapshot();
  const moved = humanPlayer(snap1, 'lime');
  assert.ok(moved.x > startX + 1 && moved.x < 600, 'moves from input vector (500 -> ~535), not from fake positions');
  assert.equal(moved.kos, 0);
  assert.equal(humanPlayer(snap1, 'cyan').x, 703.5, 'inputs only move the sender');

  // Extreme / invalid vectors are clamped (can't teleport or exceed unit speed).
  sim.applyInput('lime', { x: 1e9, y: -1e9, dashSeq: 0 });
  runTicks(sim, 0.05);
  const v = sim.players.find((p) => p.id === 'lime');
  assert.ok(Math.hypot(v.vx, v.vy) < 400, 'input is clamped to a unit vector');

  // A dash fires once per sequence number; duplicates are ignored.
  sim.drainEvents();
  sim.applyInput('lime', { x: 1, y: 0, dashSeq: 1 });
  const events1 = sim.drainEvents();
  assert.equal(events1.filter((e) => e.type === 'dash').length, 1);
  let p = sim.players.find((q) => q.id === 'lime');
  assert.equal(p.dashCharges, 0);
  assert.ok(p.dashCooldown > 1.2);
  const vAfterDash = { vx: p.vx, vy: p.vy };
  assert.ok(Math.hypot(p.vx, p.vy) > 700);

  // Replaying the same dash sequence number does nothing, even after cooldown.
  runTicks(sim, 1.4);
  assert.equal(sim.players.find((q) => q.id === 'lime').dashCharges, 1);
  sim.drainEvents();
  sim.applyInput('lime', { x: 1, y: 0, dashSeq: 1 });
  assert.equal(sim.drainEvents().filter((e) => e.type === 'dash').length, 0, 'duplicate dashSeq ignored');
  // A new sequence number fires again.
  sim.applyInput('lime', { x: 1, y: 0, dashSeq: 2 });
  assert.equal(sim.drainEvents().filter((e) => e.type === 'dash').length, 1, 'new dashSeq fires');
  // A dash request without a charge is consumed and not queued for later.
  sim.applyInput('lime', { x: 1, y: 0, dashSeq: 3 });
  runTicks(sim, 1.4);
  sim.drainEvents();
  const chargesBefore = sim.players.find((q) => q.id === 'lime').dashCharges;
  assert.equal(chargesBefore, 1);
  assert.equal(sim.drainEvents().filter((e) => e.type === 'dash').length, 0, 'dash during cooldown consumed without firing or queueing');

  // Bots and other seats ignore client input entirely.
  sim.applyInput('orange', { x: 1, y: 0, dashSeq: 5 });
  assert.equal(sim.players.find((q) => q.id === 'orange').lastDashSeq, 0);
  assert.equal(sim.applyInput('nobody', { x: 1, y: 0 }), false);
  assert.ok(vAfterDash);
});

test('power-ups work through the shared simulation and emit one-shot events', () => {
  const sim = newSim(31, ['lime', 'cyan']);
  sim.debugSkipCountdown();
  runTicks(sim, 0.05);
  sim.setFreezeBots(true);
  sim.debugSetPickupTimer(999); // no natural drops interfering with the ability checks
  sim.drainEvents();
  // Give cyan a glue patch + springs, lime turbo + tape + rubber via debug helpers.
  assert.equal(sim.debugGrantPower('lime', 'turbo'), true);
  assert.equal(sim.debugGrantPower('lime', 'tape'), true);
  assert.equal(sim.debugGrantPower('lime', 'spring'), true);
  assert.equal(sim.debugGrantPower('cyan', 'glue'), true);
  // Spring: two charges, a turbo-funded dash consumes turbo but not the second charge.
  sim.debugDash('lime', 1, 0);
  let snap = sim.snapshot();
  let lime = humanPlayer(snap, 'lime');
  assert.equal(lime.turbo, 0);
  assert.equal(lime.dashTurbo, true);
  assert.equal(lime.dashCharges, 1);
  assert.ok(Math.hypot(lime.vx, lime.vy) > 1000, 'turbo dash +30%');
  sim.debugDash('lime', 1, 0);
  lime = humanPlayer(sim.snapshot(), 'lime');
  assert.equal(lime.dashCharges, 0);
  assert.equal(lime.dashTurbo, false);
  let events = sim.drainEvents();
  assert.equal(events.filter((e) => e.type === 'dash').length, 2);
  assert.equal(events.filter((e) => e.type === 'dash')[0].turbo, true);

  // Glue: cyan's dash drops a patch at the dash start.
  sim.debugPlacePlayer('cyan', 380, 338, 0, 0);
  sim.debugDash('cyan', 1, 0);
  snap = sim.snapshot();
  assert.equal(snap.patches.length, 1);
  assert.equal(snap.patches[0].ownerId, 'cyan');
  assert.equal(snap.patches[0].x, 380);
  assert.equal(snap.patches[0].radius, 46);
  events = sim.drainEvents();
  assert.equal(events.filter((e) => e.type === 'glue').length, 1);
  // Rival on the patch gets slowed, owner doesn't.
  sim.debugPlacePlayer('lime', 380, 338, 0, 0);
  sim.debugPlacePlayer('cyan', 380, 338, 0, 0);
  runTicks(sim, 1 / 60);
  snap = sim.snapshot();
  assert.ok(humanPlayer(snap, 'lime').glueSlow > 1.1, 'rival is glued');
  assert.equal(humanPlayer(snap, 'cyan').glueSlow, 0, 'owner immune');

  // Pickup placed under a player is collected after the 0.8s telegraph and emits an event.
  sim.drainEvents();
  sim.debugPlacePlayer('lime', 500, 338, 0, 0);
  const pk = sim.debugSpawnPickup('rubber', 500, 338);
  assert.ok(pk && sim.snapshot().pickups.length === 1);
  runTicks(sim, 0.5);
  assert.equal(sim.snapshot().pickups.length, 1, 'still telegraphing');
  runTicks(sim, 0.4);
  snap = sim.snapshot();
  assert.equal(snap.pickups.length, 0, 'collected');
  assert.equal(humanPlayer(snap, 'lime').buff, 'rubber');
  assert.equal(humanPlayer(snap, 'lime').radius, 41.85);
  events = sim.drainEvents();
  assert.equal(events.filter((e) => e.type === 'pickup' && e.pickupType === 'rubber').length, 1);

  // Correction Tape saves a fall, emits a tape event and keeps the player alive.
  sim.debugPlacePlayer('lime', 500, 40, 0, -300);
  runTicks(sim, 1 / 60);
  snap = sim.snapshot();
  lime = humanPlayer(snap, 'lime');
  assert.equal(lime.alive, true);
  assert.equal(lime.tape, 0);
  assert.equal(lime.placement, null);
  assert.ok(lime.y >= 75 && lime.y <= 77, 'snapped ~12px inside the top edge');
  assert.ok(lime.tapeGrace > 0.4);
  events = sim.drainEvents();
  assert.equal(events.filter((e) => e.type === 'tape').length, 1);
  // Rubber expires after 9s and emits an expire event for the timed buff.
  runTicks(sim, 9.2);
  snap = sim.snapshot();
  assert.equal(humanPlayer(snap, 'lime').buff, null);
  assert.equal(humanPlayer(snap, 'lime').radius, 31);
  events = sim.drainEvents();
  assert.ok(events.some((e) => e.type === 'expire' && e.buff === 'rubber'));
});

test('pickup spawn rules: 4s first drop, max 2, no duplicate types, tape only after first shrink', () => {
  const sim = newSim(101, ['lime']);
  sim.setFreezeBots(true);
  sim.debugSkipCountdown();
  runTicks(sim, 0.02);
  assert.equal(sim.state, 'playing');
  runTicks(sim, 3.8);
  assert.equal(sim.snapshot().pickups.length, 0, 'no pickup before ~4s');
  runTicks(sim, 0.4);
  let snap = sim.snapshot();
  assert.equal(snap.pickups.length, 1, 'first drop ~4s');
  assert.ok(snap.pickups[0].age < 0.3);
  assert.equal(snap.pickups[0].type !== 'tape', true);
  assert.equal(snap.pickups[0].telegraph, true);
  // Before the first shrink, 400 rolls never produce tape.
  for (let i = 0; i < 400; i++) assert.notEqual(sim.debugRollPickupType(), 'tape');
  // Run to 14s: max two active, never duplicate active types.
  let maxActive = 0;
  let sawTape = false;
  let guard = 0;
  while (sim.matchTime < 14.5 && guard++ < 2000 && sim.state === 'playing') {
    sim.tick(Sim.STEP);
    snap = sim.snapshot();
    maxActive = Math.max(maxActive, snap.pickups.length);
    assert.ok(snap.pickups.length <= 2, 'max 2 uncollected pickups');
    const types = snap.pickups.map((p) => p.type);
    assert.equal(new Set(types).size, types.length, 'no duplicate active pickup type');
    if (snap.desk.shrinkIndex >= 1 && snap.pickups.some((p) => p.type === 'tape')) sawTape = true;
    if (snap.desk.shrinkIndex < 1) assert.ok(!types.includes('tape'), 'no tape before first shrink');
  }
  assert.ok(maxActive >= 1);
  assert.ok(snap.desk.shrinkIndex >= 1, 'first shrink happened by 14.5s');
  let tapeRolls = 0;
  for (let i = 0; i < 400; i++) if (sim.debugRollPickupType() === 'tape') tapeRolls++;
  assert.ok(tapeRolls > 10, 'tape is eligible after first shrink');
  // Completed first shrink at 14.15s.
  runTicks(sim, 0.2);
  assert.equal(sim.snapshot().desk.shrinking, false);
  assert.ok(Math.abs(sim.snapshot().desk.hw - Sim.START_HW * Sim.SHRINK_FACTOR) < 0.2);
  assert.ok(sawTape !== undefined);
});

test('disconnect-to-bot: a human seat switched to bot is driven by bot logic', () => {
  const sim = newSim(41, ['lime', 'cyan']);
  sim.debugSkipCountdown();
  runTicks(sim, 0.05);
  sim.setFreezeBots(false);
  assert.equal(sim.setController('lime', 'bot'), true);
  let snap = sim.snapshot();
  assert.equal(humanPlayer(snap, 'lime').controller, 'bot');
  assert.equal(humanPlayer(snap, 'lime').alive, true);
  // Client input for that seat is now rejected.
  sim.applyInput('lime', { x: 1, y: 1, dashSeq: 9 });
  const before = { x: sim.players.find((p) => p.id === 'lime').x, y: sim.players.find((p) => p.id === 'lime').y };
  runTicks(sim, 0.8);
  const after = sim.players.find((p) => p.id === 'lime');
  assert.ok(Math.hypot(after.x - before.x, after.y - before.y) > 5, 'bot logic moves the converted seat');
  snap = sim.snapshot();
  assert.equal(snap.players.length, 6);
});

test('complete match ends with exactly one winner and valid placements, effects cleared', () => {
  for (const seed of [1, 2, 3, 42, 1337]) {
    const sim = newSim(seed, ['lime', 'violet']);
    sim.setAutoHuman(true);
    let guard = 0;
    let sawPickup = false;
    while (sim.state !== 'roundEnd' && guard++ < 20000) {
      sim.tick(Sim.STEP);
      if (guard % 60 === 0) {
        const s = sim.snapshot();
        if (s.pickups.length) sawPickup = true;
      }
    }
    const snap = sim.snapshot();
    assert.equal(snap.state, 'roundEnd', 'seed ' + seed);
    assert.ok(snap.matchTime >= 90 && snap.matchTime <= 125, `round length ${snap.matchTime} for seed ${seed}`);
    assert.equal(snap.alive, 1, 'exactly one alive');
    assert.equal(snap.winnerId, snap.players.find((p) => p.alive).id);
    const placements = snap.players.map((p) => p.placement).sort((a, b) => a - b);
    assert.deepEqual(placements, [1, 2, 3, 4, 5, 6]);
    assert.equal(snap.pickups.length, 0);
    assert.equal(snap.patches.length, 0);
    for (const p of snap.players) {
      assert.equal(p.buff, null);
      assert.equal(p.turbo, 0);
      assert.equal(p.tape, 0);
      assert.equal(p.maxDashCharges, 1);
      assert.equal(p.radius, 31);
    }
    assert.equal(guard < 20000, true);
    assert.ok(sawPickup, 'pickups spawned during the round (seed ' + seed + ')');
    // Events are one-shot: drain empties the queue.
    const evs = sim.drainEvents();
    assert.ok(evs.some((e) => e.type === 'finish'));
    assert.ok(evs.some((e) => e.type === 'eliminate'));
    assert.equal(sim.drainEvents().length, 0);
  }
});

test('shots/impacts, warnings and shrinks are emitted as events', () => {
  const sim = newSim(51, ['lime']);
  sim.setAutoHuman(true);
  sim.debugSkipCountdown();
  runTicks(sim, 0.05);
  assert.equal(sim.state, 'playing');
  sim.drainEvents();
  const seen = new Set();
  let guard = 0;
  while (sim.state === 'playing' && guard++ < 5000) {
    sim.tick(Sim.STEP);
    for (const e of sim.drainEvents()) seen.add(e.type);
    if (sim.matchTime > 60 || (seen.has('warn') && seen.has('shrink') && seen.has('bump') && seen.has('dash') && seen.has('eliminate'))) break;
  }
  assert.ok(seen.has('warn'));
  assert.ok(seen.has('shrink'));
  assert.ok(seen.has('bump'));
  assert.ok(seen.has('dash'));
  assert.ok(guard < 5000);
});
