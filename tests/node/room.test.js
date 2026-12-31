'use strict';
/* Room + protocol checks for server.js (real WebSocket clients, no browser). Run via `npm test`. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createDeskServer, isValidCodeFormat, CODE_ALPHABET } = require('../../server.js');
const Sim = require('../../sim.js');
const WebSocket = require('ws');

async function withServer(opts, fn) {
  const srv = createDeskServer(Object.assign({ testMode: true, manualTick: true, quiet: true }, opts || {}));
  const addr = await srv.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${addr.port}`;
  try {
    return await fn(srv, addr.port, base);
  } finally {
    await srv.close();
  }
}

function connect(port, wsOpts = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, wsOpts);
  const client = { ws, msgs: [], waiters: [], closed: false, closeInfo: null, errors: [], hello: null };
  ws.on('message', (data) => {
    let m;
    try { m = JSON.parse(data.toString()); } catch (err) { return; }
    client.msgs.push(m);
    if (m.type === 'hello') client.hello = m;
    for (const w of client.waiters.slice()) {
      if (w.pred(m)) {
        client.waiters.splice(client.waiters.indexOf(w), 1);
        clearTimeout(w.timer);
        w.resolve(m);
      }
    }
  });
  ws.on('close', (code, reason) => {
    client.closed = true;
    client.closeInfo = { code, reason: reason ? reason.toString() : '' };
  });
  ws.on('error', (err) => { client.errors.push(String(err && err.message)); });
  client.send = (obj) => ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
  client.next = (pred, timeout = 2500) => new Promise((resolve, reject) => {
    const w = { pred, resolve };
    w.timer = setTimeout(() => {
      const i = client.waiters.indexOf(w);
      if (i >= 0) client.waiters.splice(i, 1);
      reject(new Error('timeout waiting for ws message; last=' + JSON.stringify(client.msgs.slice(-3)).slice(0, 500)));
    }, timeout);
    client.waiters.push(w);
  });
  client.last = (type) => [...client.msgs].reverse().find((m) => m.type === type);
  client.close = () => new Promise((res) => {
    if (client.closed) return res();
    ws.once('close', () => res());
    ws.close();
  });
  return new Promise((resolve, reject) => {
    const opened = () => {
      // Resolve once the server's hello greeting has been processed so tests
      // that call client.next() afterwards only wait on future messages.
      const started = Date.now();
      const poll = setInterval(() => {
        if (client.hello || client.closed || Date.now() - started > 500) {
          clearInterval(poll);
          resolve(client);
        }
      }, 5);
    };
    ws.once('open', opened);
    ws.once('error', reject);
  });
}

// Give the server's event loop a chance to read messages just sent by a client.
function flush(ms = 25) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitUntil(fn, timeout = 2000, interval = 15) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, interval));
  }
  return !!fn();
}

async function createDesk(c, ink = 'lime') {
  const p = c.next((m) => m.type === 'room');
  c.send({ type: 'create', v: 1, ink });
  return (await p).room;
}

async function joinDesk(c, code, ink) {
  const p = c.next((m) => m.type === 'room');
  c.send({ type: 'join', v: 1, code, ink });
  return (await p).room;
}

function roomWait(c) { return c.next((m) => m.type === 'room'); }
function stateWait(c) { return c.next((m) => m.type === 'state'); }
function errorWait(c) { return c.next((m) => m.type === 'error'); }

async function step(srv, clients, seconds) {
  const waits = clients.map((c) => stateWait(c));
  srv.stepSim(seconds);
  return Promise.all(waits);
}

// Start a match as host and advance through the 3s countdown into playing.
async function startAndPlay(srv, host, clients) {
  const waits = clients.map((c) => stateWait(c));
  const roomWaits = clients.map((c) => roomWait(c));
  host.send({ type: 'start', v: 1 });
  const states = await Promise.all(waits);
  await Promise.all(roomWaits);
  await step(srv, clients, Sim.COUNTDOWN + 0.1);
  return states;
}

test('health, static files, traversal denial and protocol validation', async () => {
  await withServer({}, async (srv, port, base) => {
    // Health check
    const health = await fetch(base + '/health');
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true });
    // Static files on the same origin
    const idx = await fetch(base + '/');
    assert.equal(idx.status, 200);
    assert.ok((await idx.text()).includes('Eraser Shove'));
    for (const p of ['/game.js', '/sim.js', '/styles.css']) {
      const r = await fetch(base + p);
      assert.equal(r.status, 200, p);
      assert.ok((r.headers.get('content-type') || '').match(/javascript|css/), p + ' content-type');
    }
    // Path traversal / sensitive files are never served
    for (const p of ['/..%2f..%2fREADME.md', '/%2e%2e/%2e%2e/Windows/win.ini', '/../server.js', '/server.js', '/package.json', '/tests/README.md', '/node_modules/ws/package.json', '/.gitignore']) {
      const r = await fetch(base + p);
      assert.ok([403, 404].includes(r.status), `${p} should be denied, got ${r.status}`);
    }
    const wsGet = await fetch(base + '/ws');
    assert.equal(wsGet.status, 426);
    const post = await fetch(base + '/', { method: 'POST' });
    assert.equal(post.status, 405);

    const c = await connect(port);
    assert.equal(c.hello.v, 1);
    // Protocol version mismatch is rejected with a readable reason and creates nothing.
    c.send({ type: 'create', v: 99, ink: 'lime' });
    const verr = await errorWait(c);
    assert.equal(verr.code, 'version');
    assert.match(verr.message, /version/i);
    assert.equal(srv.rooms.size, 0);
    // Bad JSON, unknown types, bad codes, unknown rooms
    c.send('not json at all');
    assert.equal((await errorWait(c)).code, 'bad_message');
    c.send({ type: 'bogus' });
    assert.equal((await errorWait(c)).code, 'unknown_type');
    c.send({ type: 'join', v: 1, code: 'abc', ink: 'lime' });
    const badCode = await errorWait(c);
    assert.equal(badCode.code, 'bad_code');
    assert.match(badCode.message, /4 letters or numbers/);
    c.send({ type: 'join', v: 1, code: 'ZZZZ', ink: 'lime' });
    const nf = await errorWait(c);
    assert.equal(nf.code, 'not_found');
    assert.match(nf.message, /ZZZZ/);
    // Binary frames are rejected readably.
    c.ws.send(Buffer.from([1, 2, 3]), { binary: true });
    assert.equal((await errorWait(c)).code, 'bad_message');
    // Message size limit: > 4096 bytes closes the socket (1009).
    c.send({ type: 'ping', v: 1, pad: 'x'.repeat(5000) });
    assert.ok(await waitUntil(() => c.closed, 1500), 'oversized message should close the connection');
    assert.equal(c.closeInfo.code, 1009);
  });
});

test('test hooks are disabled when the server is not in test mode', async () => {
  await withServer({ testMode: false }, async (srv, port) => {
    const c = await connect(port);
    c.send({ type: 'test', v: 1, action: 'advance', seconds: 10 });
    const err = await errorWait(c);
    assert.equal(err.code, 'forbidden');
  });
});

test('room codes, create/join, requested Inks, reassignment, full and in-progress rejection', async () => {
  await withServer({}, async (srv, port) => {
    const c1 = await connect(port);
    const c2 = await connect(port);
    const c3 = await connect(port);

    // Create: 4-char unambiguous code, host, requested Ink, all six seats listed.
    const r1 = await createDesk(c1, 'cyan');
    assert.equal(r1.code.length, 4);
    assert.ok(isValidCodeFormat(r1.code), 'code uses the unambiguous alphabet');
    for (const ch of r1.code) assert.ok(!'0O1I'.includes(ch));
    assert.equal(r1.phase, 'lobby');
    assert.equal(r1.hostId, r1.youClientId);
    assert.equal(r1.youInk, 'cyan');
    assert.equal(r1.canStart, true);
    assert.equal(r1.players, 1);
    assert.equal(r1.seats.length, 6);
    assert.deepEqual(r1.seats.map((s) => s.ink), Sim.INK_IDS);
    assert.equal(r1.seats.find((s) => s.ink === 'cyan').occupied, true);
    assert.equal(r1.seats.find((s) => s.ink === 'cyan').isHost, true);
    assert.equal(r1.seats.find((s) => s.ink === 'cyan').isYou, true);
    assert.equal(r1.seats.filter((s) => !s.occupied).length, 5);
    assert.ok(CODE_ALPHABET.includes(r1.code[0]));

    // Join is case-insensitive and the requested free Ink is honoured.
    const roomB = roomWait(c1);
    const r2 = await joinDesk(c2, '  ' + r1.code.toLowerCase() + ' ', 'lime');
    assert.equal(r2.youInk, 'lime');
    assert.equal(r2.hostId, r1.hostId);
    assert.equal(r2.canStart, false, 'non-host cannot start');
    assert.equal(r2.seats.find((s) => s.ink === 'cyan').isHost, true);
    assert.equal(r2.seats.find((s) => s.ink === 'lime').isYou, true);
    assert.equal(r2.seats.find((s) => s.ink === 'lime').isHost, false);
    const b1 = (await roomB).room;
    assert.equal(b1.players, 2);
    assert.equal(b1.seats.find((s) => s.ink === 'lime').occupied, true);
    assert.equal(b1.seats.find((s) => s.ink === 'lime').isYou, false);

    // Requesting a taken Ink assigns the first free Ink and explains why.
    const noticeP = c3.next((m) => m.type === 'notice');
    const r3 = await joinDesk(c3, r1.code, 'lime');
    const notice = await noticeP;
    assert.equal(notice.code, 'ink_taken');
    assert.match(notice.message, /Lime was already taken/);
    assert.equal(r3.youInk, 'orange', 'first free Ink in seat order');
    assert.match(notice.message, /Orange/);

    // Fill the remaining seats (pink, violet, yellow), then reject a 7th player as full.
    const clients = [c1, c2, c3];
    const c4 = await connect(port);
    clients.push(c4);
    const r4 = await joinDesk(c4, r1.code, 'pink');
    assert.equal(r4.youInk, 'pink');
    assert.equal(r4.players, 4);
    for (const ink of ['violet', 'yellow']) {
      const c = await connect(port);
      clients.push(c);
      const r = await joinDesk(c, r1.code, ink);
      assert.equal(r.youInk, ink);
      assert.equal(r.players, clients.length);
    }
    const full = await connect(port);
    const fullErrP = errorWait(full);
    full.send({ type: 'join', v: 1, code: r1.code, ink: 'lime' });
    const fullErr = await fullErrP;
    assert.equal(fullErr.code, 'full');
    assert.match(fullErr.message, /full \(6 of 6 players\)/);
    await full.close();

    // Invalid Ink on create falls back to the first free seat (lime).
    const cNew = await connect(port);
    const rNew = await createDesk(cNew, 'not-an-ink');
    assert.equal(rNew.youInk, 'lime');
    assert.notEqual(rNew.code, r1.code, 'codes are collision-checked unique');
    await cNew.close();

    // Joining an in-progress match is rejected with a helpful message.
    await startAndPlay(srv, c1, [c1, c2, c3]);
    const late = await connect(port);
    const lateErrP = errorWait(late);
    late.send({ type: 'join', v: 1, code: r1.code, ink: 'lime' });
    const lateErr = await lateErrP;
    assert.equal(lateErr.code, 'in_progress');
    assert.match(lateErr.message, /already in progress/);
    await late.close();

    for (const c of clients) await c.close();
    assert.ok(await waitUntil(() => srv.rooms.size === 0, 1000), 'empty rooms are destroyed');
  });
});

test('Ink switching is first-come-first-served and never puts two players on one Ink', async () => {
  await withServer({}, async (srv, port) => {
    const c1 = await connect(port);
    const c2 = await connect(port);
    const r1 = await createDesk(c1, 'cyan');
    await joinDesk(c2, r1.code, 'lime');

    // First request for Pink wins it (server serialises the two messages).
    const p1 = c1.next((m) => m.type === 'room' && m.room.seats.find((s) => s.ink === 'pink').occupied);
    c1.send({ type: 'selectInk', v: 1, ink: 'pink' });
    const u1 = await p1;
    assert.equal(u1.room.seats.find((s) => s.ink === 'pink').clientId, u1.room.hostId);
    assert.equal(u1.room.youInk, 'pink');
    // Second player asks for Pink: rejected with an inline-friendly error + refreshed seats.
    const p2 = c2.next((m) => m.type === 'room');
    const errP = errorWait(c2);
    c2.send({ type: 'selectInk', v: 1, ink: 'pink' });
    const [u2, err] = await Promise.all([p2, errP]);
    assert.equal(err.code, 'ink_taken');
    assert.match(err.message, /Pink was just taken\. Pick another Ink\./);
    assert.equal(u2.room.youInk, 'lime', 'loser keeps their Ink');
    assert.equal(u2.room.seats.find((s) => s.ink === 'pink').clientId, u1.room.youClientId, 'only the winner owns Pink');
    assert.equal(u2.room.seats.find((s) => s.ink === 'lime').isYou, true);
    const room = srv.rooms.get(r1.code);
    const byInk = new Map();
    for (const m of room.members.values()) {
      assert.ok(!byInk.has(m.ink), 'no duplicate ink ownership on the server');
      byInk.set(m.ink, m.id);
    }
    assert.equal(room.members.size, 2);

    // A free Ink can be selected; selecting your own Ink is a harmless no-op.
    const swapped = c2.next((m) => m.type === 'room' && m.room.youInk === 'yellow');
    c2.send({ type: 'selectInk', v: 1, ink: 'yellow' });
    assert.equal((await swapped).room.youInk, 'yellow');
    assert.equal(room.members.get(u2.room.youClientId).ink, 'yellow');

    // Unknown Ink is rejected; Inks lock once the match starts.
    c1.send({ type: 'selectInk', v: 1, ink: 'teal' });
    assert.equal((await errorWait(c1)).code, 'bad_ink');
    await startAndPlay(srv, c1, [c1, c2]);
    c2.send({ type: 'selectInk', v: 1, ink: 'violet' });
    assert.equal((await errorWait(c2)).code, 'in_progress');
    await c1.close();
    await c2.close();
  });
});

test('host-only start, bots fill empty seats, everyone enters countdown together and input waits for playing', async () => {
  await withServer({}, async (srv, port) => {
    const host = await connect(port);
    const guest = await connect(port);
    const r1 = await createDesk(host, 'lime');
    await joinDesk(guest, r1.code, 'cyan');

    // Non-host cannot start.
    guest.send({ type: 'start', v: 1 });
    assert.equal((await errorWait(guest)).code, 'not_host');
    assert.equal(srv.rooms.get(r1.code).phase, 'lobby');

    // Host starts: both get the room update + identical countdown snapshot.
    const roomP = [roomWait(host), roomWait(guest)];
    const stateP = [stateWait(host), stateWait(guest)];
    host.send({ type: 'start', v: 1 });
    const [rh, rg] = await Promise.all(roomP);
    const [sh, sg] = await Promise.all(stateP);
    assert.equal(rh.room.phase, 'match');
    assert.equal(rg.room.phase, 'match');
    assert.equal(sh.snapshot.state, 'countdown');
    assert.equal(sh.snapshot.countdownLeft, 3);
    assert.equal(sh.snapshot.matchTime, 0);
    assert.deepEqual(sh.snapshot, sg.snapshot, 'both clients receive the same authoritative snapshot');
    const ctrl = Object.fromEntries(sh.snapshot.players.map((p) => [p.id, p.controller]));
    assert.deepEqual(ctrl, { lime: 'human', cyan: 'human', orange: 'bot', pink: 'bot', violet: 'bot', yellow: 'bot' });
    assert.equal(sh.snapshot.players.length, 6, 'six erasers always participate');
    assert.equal(sh.snapshot.alive, 6);

    // Input during countdown is ignored (and not queued).
    host.send({ type: 'input', v: 1, x: 1, y: 0, dashSeq: 1 });
    guest.send({ type: 'input', v: 1, x: -1, y: 0, dashSeq: 1 });
    await flush();
    let [m1] = await step(srv, [host, guest], 1.0);
    assert.equal(m1.snapshot.state, 'countdown');
    assert.equal(m1.snapshot.players.find((p) => p.id === 'lime').x, 500);
    assert.equal(m1.snapshot.players.find((p) => p.id === 'lime').dashCharges, 1);
    // Countdown reaches GO -> playing.
    const res = await step(srv, [host, guest], 2.1);
    assert.equal(res[0].snapshot.state, 'playing');
    assert.deepEqual(res[0].snapshot, res[1].snapshot);
    assert.ok(res[0].events.some((e) => e.type === 'go'));
    assert.equal(res[0].snapshot.players.find((p) => p.id === 'lime').x, 500, 'no movement queued from countdown input');
    assert.equal(res[0].snapshot.players.find((p) => p.id === 'cyan').x, 703.5);

    // Now movement works and each client only controls its own Ink.
    host.send({ type: 'input', v: 1, x: 1, y: 0 });
    guest.send({ type: 'input', v: 1, x: -1, y: 0 });
    await flush();
    const after = await step(srv, [host, guest], 0.5);
    assert.deepEqual(after[0].snapshot, after[1].snapshot);
    const lime = after[0].snapshot.players.find((p) => p.id === 'lime');
    const cyan = after[0].snapshot.players.find((p) => p.id === 'cyan');
    assert.ok(lime.x > 510, 'host moved Lime right');
    assert.ok(cyan.x < 690, 'guest moved Cyan left');
    assert.equal(after[0].snapshot.players.find((p) => p.id === 'orange').controller, 'bot');
    assert.deepEqual(after[0].snapshot, JSON.parse(JSON.stringify(srv.rooms.get(r1.code).sim.snapshot())));
    await host.close();
    await guest.close();

    // Host may start alone: every empty seat becomes a bot.
    const soloHost = await connect(port);
    const soloRoom = await createDesk(soloHost, 'violet');
    const sP = stateWait(soloHost);
    soloHost.send({ type: 'start', v: 1 });
    const soloState = await sP;
    const soloCtrl = Object.fromEntries(soloState.snapshot.players.map((p) => [p.id, p.controller]));
    assert.deepEqual(soloCtrl, { lime: 'bot', cyan: 'bot', orange: 'bot', pink: 'bot', violet: 'human', yellow: 'bot' });
    assert.equal(soloState.snapshot.players.length, 6);
    await soloHost.close();
    void soloRoom;
  });
});

test('authoritative online play: fake fields ignored, dash dedupe, state sync, power-ups via shared sim', async () => {
  await withServer({}, async (srv, port) => {
    const host = await connect(port);
    const guest = await connect(port);
    const r1 = await createDesk(host, 'lime');
    await joinDesk(guest, r1.code, 'cyan');
    await startAndPlay(srv, host, [host, guest]);
    const room = srv.rooms.get(r1.code);
    room.sim.setFreezeBots(true); // keep the four bots still so the human input checks are deterministic

    // Client-supplied position / score / cooldown fields are ignored.
    host.send({ type: 'input', v: 1, x: 1, y: 0, dashSeq: 0, px: 9999, xPos: 9999, kos: 99, dashCooldown: 0 });
    guest.send({ type: 'input', v: 1, x: -1, y: 0, dashSeq: 0 });
    await flush();
    let [s1, s2] = await step(srv, [host, guest], 0.25);
    assert.deepEqual(s1.snapshot, s2.snapshot, 'state sync across clients');
    let lime = s1.snapshot.players.find((p) => p.id === 'lime');
    assert.equal(lime.kos, 0);
    assert.ok(lime.x > Sim.CX + 4 && lime.x < 600, 'position comes from simulation (starts at 500, moves right), not from fake px');
    const cyanBefore = s1.snapshot.players.find((p) => p.id === 'cyan');
    assert.ok(cyanBefore.x < 703.5, 'guest moved Cyan left');

    // A dash sequence fires exactly once; duplicates during and after cooldown are ignored.
    host.send({ type: 'input', v: 1, x: 1, y: 0, dashSeq: 1 });
    await flush();
    [s1, s2] = await step(srv, [host, guest], 1 / 60);
    assert.deepEqual(s1.snapshot, s2.snapshot);
    lime = s1.snapshot.players.find((p) => p.id === 'lime');
    assert.equal(lime.dashCharges, 0);
    assert.equal(lime.dashTime > 0.1, true);
    assert.equal(s1.events.filter((e) => e.type === 'dash' && e.playerId === 'lime').length, 1);
    // Stop steering so Lime stays on the desk while we wait out the cooldown.
    host.send({ type: 'input', v: 1, x: 0, y: 0 });
    await flush();
    // Replaying dashSeq 1 immediately: no second dash, no queued extra dash.
    host.send({ type: 'input', v: 1, x: 0, y: 0, dashSeq: 1 });
    await flush();
    [s1] = await step(srv, [host, guest], 1 / 60);
    assert.equal(s1.events.filter((e) => e.type === 'dash' && e.playerId === 'lime').length, 0, 'duplicate dashSeq ignored');
    assert.equal(s1.snapshot.players.find((p) => p.id === 'lime').dashCharges, 0);
    // Wait for the cooldown to restore the charge, then replay the stale sequence: still ignored.
    await step(srv, [host, guest], 1.5);
    host.send({ type: 'input', v: 1, x: 0, y: 0, dashSeq: 1 });
    await flush();
    [s1] = await step(srv, [host, guest], 1 / 60);
    assert.equal(s1.events.filter((e) => e.type === 'dash' && e.playerId === 'lime').length, 0, 'stale dashSeq ignored');
    assert.equal(s1.snapshot.players.find((p) => p.id === 'lime').dashCharges, 1);
    // A fresh sequence number fires.
    host.send({ type: 'input', v: 1, x: 1, y: 0, dashSeq: 2 });
    await flush();
    [s1] = await step(srv, [host, guest], 1 / 60);
    assert.equal(s1.events.filter((e) => e.type === 'dash' && e.playerId === 'lime').length, 1);
    // Invalid input values are dropped without corrupting state.
    host.send({ type: 'input', v: 1, x: 'fast', y: null, dashSeq: -3 });
    host.send({ type: 'input', v: 1, x: null, y: 2, dashSeq: 1e12 });
    await flush();
    [s1, s2] = await step(srv, [host, guest], 0.1);
    assert.deepEqual(s1.snapshot, s2.snapshot);
    assert.ok(Number.isFinite(s1.snapshot.players.find((p) => p.id === 'lime').x));

    // Power-ups online: the server's shared simulation grants them and both clients see the same state.
    room.sim.debugPlacePlayer('lime', 480, 400, 0, 0);
    room.sim.debugPlacePlayer('cyan', 520, 280, 0, 0);
    room.sim.debugGrantPower('lime', 'turbo');
    room.sim.debugGrantPower('lime', 'spring');
    host.send({ type: 'input', v: 1, x: 0, y: 0 });
    guest.send({ type: 'input', v: 1, x: 0, y: 0 });
    await flush();
    [s1, s2] = await step(srv, [host, guest], 0.05);
    assert.deepEqual(s1.snapshot, s2.snapshot);
    lime = s1.snapshot.players.find((p) => p.id === 'lime');
    assert.equal(lime.turbo, 1);
    assert.equal(lime.buff, 'spring');
    assert.equal(lime.maxDashCharges, 2);
    assert.equal(lime.dashCharges, 2);
    // Natural pickup collection on the server emits a pickup event and applies the power.
    const pk = room.sim.debugSpawnPickup('rubber', 520, 280);
    assert.ok(pk);
    await step(srv, [host, guest], 0.5);
    [s1, s2] = await step(srv, [host, guest], 0.45);
    assert.deepEqual(s1.snapshot, s2.snapshot);
    assert.equal(s1.snapshot.players.find((p) => p.id === 'cyan').buff, 'rubber');
    assert.ok(s1.events.some((e) => e.type === 'pickup' && e.pickupType === 'rubber' && e.playerId === 'cyan'));
    // Turbo Tip + Spare Spring dash: authoritative speed/bonus, turbo spent, one charge left.
    host.send({ type: 'input', v: 1, x: 1, y: 0, dashSeq: 3 });
    await flush();
    [s1, s2] = await step(srv, [host, guest], 1 / 60);
    const dashEv = s1.events.find((e) => e.type === 'dash' && e.playerId === 'lime');
    assert.ok(dashEv && dashEv.turbo === true, 'turbo dash event');
    lime = s1.snapshot.players.find((p) => p.id === 'lime');
    assert.equal(lime.turbo, 0);
    assert.equal(lime.dashTurbo, true);
    assert.equal(lime.dashCharges, 1);
    assert.ok(Math.hypot(lime.vx, lime.vy) > 850, 'turbo dash speed applied by the server');
    assert.deepEqual(s1.snapshot, s2.snapshot);
    await host.close();
    await guest.close();
  });
});

test('disconnect during a match turns the seat into a bot, migrates host, and the match still ends with one winner', async () => {
  await withServer({}, async (srv, port) => {
    const host = await connect(port);
    const guest = await connect(port);
    const third = await connect(port);
    const r1 = await createDesk(host, 'lime');
    await joinDesk(guest, r1.code, 'cyan');
    await joinDesk(third, r1.code, 'orange');
    await startAndPlay(srv, host, [host, guest, third]);
    const room = srv.rooms.get(r1.code);
    const hostId = room.hostId;

    // Host drops mid-match: seat -> bot immediately, host -> earliest joined remaining human (guest).
    const gRoomP = roomWait(guest);
    const tRoomP = roomWait(third);
    await host.close();
    const gRoom = (await gRoomP).room;
    const tRoom = (await tRoomP).room;
    assert.equal(gRoom.hostId, guest.msgs.find((m) => m.type === 'room').room.youClientId);
    assert.notEqual(gRoom.hostId, hostId);
    assert.equal(tRoom.hostId, gRoom.hostId);
    assert.equal(gRoom.seats.find((s) => s.ink === 'lime').occupied, false, 'freed seat');
    assert.equal(gRoom.seats.find((s) => s.ink === 'cyan').isHost, true);
    assert.equal(gRoom.players, 2);
    const [st] = await step(srv, [guest, third], 0.2);
    assert.equal(st.snapshot.players.length, 6, 'still six erasers');
    assert.equal(st.snapshot.players.find((p) => p.id === 'lime').controller, 'bot', 'disconnected human seat becomes a bot');
    assert.equal(st.snapshot.players.find((p) => p.id === 'cyan').controller, 'human');
    assert.equal(st.snapshot.players.find((p) => p.id === 'orange').controller, 'human');

    // New host (guest) can fast-forward the round with the test hook (test mode only).
    const endP1 = stateWait(guest);
    const endP2 = stateWait(third);
    guest.send({ type: 'test', v: 1, action: 'advance', seconds: 130 });
    const [end1, end2] = await Promise.all([endP1, endP2]);
    assert.equal(end1.snapshot.state, 'roundEnd');
    assert.deepEqual(end1.snapshot, end2.snapshot, 'all clients share the final result');
    assert.equal(end1.snapshot.alive, 1);
    const alive = end1.snapshot.players.filter((p) => p.alive);
    assert.equal(alive.length, 1);
    assert.equal(end1.snapshot.winnerId, alive[0].id);
    assert.deepEqual(end1.snapshot.players.map((p) => p.placement).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6]);
    assert.equal(end1.snapshot.players.length, 6);
    assert.ok(end1.snapshot.matchTime >= 90, 'round length still at least 90s');

    // Non-host cannot rematch or send everyone back to the lobby.
    third.send({ type: 'rematch', v: 1 });
    assert.equal((await errorWait(third)).code, 'not_host');
    third.send({ type: 'toLobby', v: 1 });
    assert.equal((await errorWait(third)).code, 'not_host');

    // Host rematch: new match immediately for everyone, same human seats, bots refilled.
    const rmRoomP = [roomWait(guest), roomWait(third)];
    const rmStateP = [stateWait(guest), stateWait(third)];
    guest.send({ type: 'rematch', v: 1 });
    await Promise.all(rmRoomP);
    const [rm1, rm2] = await Promise.all(rmStateP);
    assert.equal(rm1.snapshot.state, 'countdown');
    assert.equal(rm1.epoch, 2, 'new match epoch');
    assert.equal(rm1.snapshot.countdownLeft, 3);
    assert.equal(rm1.snapshot.matchTime, 0);
    assert.deepEqual(rm1.snapshot, rm2.snapshot);
    const ctrl = Object.fromEntries(rm1.snapshot.players.map((p) => [p.id, p.controller]));
    assert.deepEqual(ctrl, { lime: 'bot', cyan: 'human', orange: 'human', pink: 'bot', violet: 'bot', yellow: 'bot' });
    assert.ok(rm1.snapshot.players.every((p) => p.placement === null && p.alive));

    // Finish the rematch, then host returns everyone to the desk lobby.
    const advP = stateWait(guest);
    guest.send({ type: 'test', v: 1, action: 'advance', seconds: 130 });
    await advP;
    const lobbyP = [roomWait(guest), roomWait(third)];
    guest.send({ type: 'toLobby', v: 1 });
    const [lg, lt] = await Promise.all(lobbyP);
    assert.equal(lg.room.phase, 'lobby');
    assert.equal(lt.room.phase, 'lobby');
    assert.equal(lg.room.hostId, lg.room.youClientId);
    assert.equal(lg.room.canStart, true);
    assert.equal(lt.room.canStart, false);
    assert.equal(lg.room.seats.find((s) => s.ink === 'lime').occupied, false);
    assert.equal(lg.room.seats.find((s) => s.ink === 'cyan').isYou, true);
    assert.equal(lg.room.seats.find((s) => s.ink === 'orange').occupied, true);
    assert.equal(lg.room.players, 2);

    // Seats are editable again in the desk lobby.
    const swapP = [roomWait(guest), roomWait(third)];
    third.send({ type: 'selectInk', v: 1, ink: 'lime' });
    const [swG, swT] = await Promise.all(swapP);
    assert.equal(swT.room.youInk, 'lime');
    assert.equal(swG.room.seats.find((s) => s.ink === 'lime').occupied, true);

    // Host leaves the desk lobby -> host migration to third; then last human leaves -> room destroyed.
    const migP = roomWait(third);
    await guest.close();
    const mig = (await migP).room;
    assert.equal(mig.hostId, mig.youClientId);
    assert.equal(mig.canStart, true);
    assert.equal(mig.players, 1);
    await third.close();
    assert.ok(await waitUntil(() => srv.rooms.size === 0 && room.members.size === 0, 1000), 'empty room is cleaned up');
  });
});

test('a non-host disconnect mid-match also converts the seat to a bot without changing host', async () => {
  await withServer({}, async (srv, port) => {
    const host = await connect(port);
    const guest = await connect(port);
    const r1 = await createDesk(host, 'lime');
    await joinDesk(guest, r1.code, 'pink');
    await startAndPlay(srv, host, [host, guest]);
    const room = srv.rooms.get(r1.code);
    const hostId = room.hostId;
    const roomP = roomWait(host);
    await guest.close();
    const rm = (await roomP).room;
    assert.equal(rm.hostId, hostId, 'host unchanged');
    assert.equal(rm.seats.find((s) => s.ink === 'pink').occupied, false);
    const [st] = await step(srv, [host], 0.2);
    assert.equal(st.snapshot.players.find((p) => p.id === 'pink').controller, 'bot');
    assert.equal(st.snapshot.players.length, 6);
    await host.close();
    assert.ok(await waitUntil(() => srv.rooms.size === 0, 1000), 'last human leaving destroys the room');
  });
});

test('lobby leave frees the Ink, migrates host to the earliest-joined remaining human, and destroys empty rooms', async () => {
  await withServer({}, async (srv, port) => {
    const c1 = await connect(port);
    const c2 = await connect(port);
    const c3 = await connect(port);
    const r1 = await createDesk(c1, 'violet');
    await joinDesk(c2, r1.code, 'lime');
    await joinDesk(c3, r1.code, 'cyan');

    // Explicit leave keeps the socket open and usable for another desk.
    const leftP = c1.next((m) => m.type === 'left');
    const roomP2 = roomWait(c2);
    const roomP3 = roomWait(c3);
    c1.send({ type: 'leave', v: 1 });
    await leftP;
    const [r2, r3] = await Promise.all([roomP2, roomP3]);
    assert.equal(r2.room.seats.find((s) => s.ink === 'violet').occupied, false);
    assert.equal(r2.room.players, 2);
    assert.equal(r3.room.youClientId !== r2.room.hostId, true, 'host is one of the remaining humans');
    const newHostId = r2.room.hostId;
    const remainingIds = [r2.room.seats.find((s) => s.ink === 'lime').clientId, r2.room.seats.find((s) => s.ink === 'cyan').clientId];
    assert.ok(remainingIds.includes(newHostId));
    // c2 joined before c3, so c2 must be host.
    assert.equal(r2.room.canStart, r2.room.youClientId === newHostId);
    assert.equal(r3.room.canStart, false);
    // c1 can create a fresh desk on the same connection.
    const c1New = await createDesk(c1, 'violet');
    assert.equal(c1New.players, 1);
    assert.notEqual(c1New.code, r1.code);
    // Closing everyone destroys both rooms.
    await c1.close();
    await c2.close();
    await c3.close();
    assert.ok(await waitUntil(() => srv.rooms.size === 0, 1000));
  });
});

test('heartbeat terminates dead sockets, rate limiting kicks in, empty rooms are cleaned up', async () => {
  await withServer({}, async (srv, port) => {
    // Dead socket: autoPong disabled, so two heartbeat passes terminate it.
    const dead = await connect(port, { autoPong: false });
    const room = await createDesk(dead, 'lime');
    assert.ok(srv.rooms.has(room.code));
    srv.heartbeat();
    await new Promise((r) => setTimeout(r, 30));
    srv.heartbeat();
    assert.ok(await waitUntil(() => dead.closed, 1000), 'unresponsive socket terminated');
    assert.ok(await waitUntil(() => srv.rooms.size === 0, 1000), 'room destroyed after its only client died');

    // Rate limit: flooding produces a readable rate_limit error (then closes after repeated strikes).
    const flood = await connect(port);
    for (let i = 0; i < 420; i++) flood.send({ type: 'ping', v: 1 });
    const sawLimit = await waitUntil(() => flood.msgs.some((m) => m.type === 'error' && m.code === 'rate_limit'), 2000);
    assert.ok(sawLimit, 'rate limit error sent');
    const lim = flood.msgs.find((m) => m.type === 'error' && m.code === 'rate_limit');
    assert.match(lim.message, /too many messages/i);
    await flood.close();
  });
});

test('sim backed by server produces pickup/power-up events that are delivered once', async () => {
  await withServer({}, async (srv, port) => {
    const host = await connect(port);
    const r1 = await createDesk(host, 'lime');
    await startAndPlay(srv, host, [host]);
    const room = srv.rooms.get(r1.code);
    room.sim.debugSetPickupTimer(999);
    const lime = room.sim.players.find((p) => p.id === 'lime');
    room.sim.debugSpawnPickup('tape', lime.x, lime.y);
    await step(srv, [host], 0.5);
    const [m1] = await step(srv, [host], 0.4);
    const events1 = m1.events.filter((e) => e.type === 'pickup' && e.pickupType === 'tape');
    assert.equal(events1.length, 1, 'pickup event delivered once');
    assert.equal(m1.snapshot.players.find((p) => p.id === 'lime').tape, 1);
    // Next broadcast carries no repeated pickup event.
    const [m2] = await step(srv, [host], 0.1);
    assert.equal(m2.events.filter((e) => e.type === 'pickup').length, 0);
    assert.equal(m2.seq > m1.seq, true);
    await host.close();
  });
});
