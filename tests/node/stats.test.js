'use strict';
/* Match counters (/api/stats, /api/stats/record, online room counting, persistence). Run via `npm test`. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDeskServer } = require('../../server.js');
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

function connect(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const client = { ws, msgs: [], waiters: [], closed: false, hello: null };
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
  ws.on('close', () => { client.closed = true; });
  ws.on('error', () => {});
  client.send = (obj) => ws.send(JSON.stringify(obj));
  client.next = (pred, timeout = 2500) => new Promise((resolve, reject) => {
    const w = { pred, resolve };
    w.timer = setTimeout(() => {
      const i = client.waiters.indexOf(w);
      if (i >= 0) client.waiters.splice(i, 1);
      reject(new Error('timeout waiting for ws message; last=' + JSON.stringify(client.msgs.slice(-3)).slice(0, 400)));
    }, timeout);
    client.waiters.push(w);
  });
  client.close = () => new Promise((res) => {
    if (client.closed) return res();
    ws.once('close', () => res());
    ws.close();
  });
  return new Promise((resolve, reject) => {
    ws.once('open', () => {
      const started = Date.now();
      const poll = setInterval(() => {
        if (client.hello || client.closed || Date.now() - started > 500) {
          clearInterval(poll);
          resolve(client);
        }
      }, 5);
    });
    ws.once('error', reject);
  });
}

async function createRoom(c, ink = 'lime') {
  const p = c.next((m) => m.type === 'room');
  c.send({ type: 'create', v: 1, ink });
  return (await p).room;
}

async function joinRoom(c, code, ink) {
  const p = c.next((m) => m.type === 'room');
  c.send({ type: 'join', v: 1, code, ink });
  return (await p).room;
}

function stateWait(c) { return c.next((m) => m.type === 'state'); }
function roomWait(c) { return c.next((m) => m.type === 'room'); }

async function startAndPlay(srv, host, clients) {
  const waits = clients.map((c) => stateWait(c));
  const roomWaits = clients.map((c) => roomWait(c));
  host.send({ type: 'start', v: 1 });
  await Promise.all(waits);
  await Promise.all(roomWaits);
  srv.stepSim(Sim.COUNTDOWN + 0.1);
}

test('stats API: defaults, solo/friends recording, validation and no-store responses', async () => {
  await withServer({}, async (srv, port, base) => {
    const first = await fetch(base + '/api/stats');
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await first.json(), { ok: true, total: 0, solo: 0, friends: 0, updatedAt: null });

    // HEAD is supported for reads.
    const head = await fetch(base + '/api/stats', { method: 'HEAD' });
    assert.equal(head.status, 200);

    const post = (body) => fetch(base + '/api/stats/record', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body)
    });

    const solo = await (await post({ mode: 'solo' })).json();
    assert.equal(solo.solo, 1);
    assert.equal(solo.friends, 0);
    assert.equal(solo.total, 1);
    assert.equal(typeof solo.updatedAt, 'string');

    const friends = await (await post({ mode: 'friends' })).json();
    assert.equal(friends.solo, 1);
    assert.equal(friends.friends, 1);
    assert.equal(friends.total, 2);

    const after = await (await fetch(base + '/api/stats')).json();
    assert.deepEqual(after, friends);

    // Validation and method handling.
    assert.equal((await post({ mode: 'nope' })).status, 400);
    assert.equal((await post({})).status, 400);
    assert.equal((await post('not json')).status, 400);
    assert.equal((await fetch(base + '/api/stats/record')).status, 405);
    assert.equal((await fetch(base + '/api/stats', { method: 'POST' })).status, 405);
    assert.equal((await post({ mode: 'solo', extra: 'x'.repeat(4000) })).status, 413);
    // Nothing above changed the counters.
    assert.deepEqual(srv.stats(), friends);
  });
});

test('stats persist to a JSON file, survive restarts, and sanitize bad files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eraser-stats-'));
  const file = path.join(dir, 'stats.json');
  try {
    await withServer({ statsFile: file }, async (srv, port, base) => {
      await fetch(base + '/api/stats/record', { method: 'POST', body: JSON.stringify({ mode: 'solo' }) });
      await fetch(base + '/api/stats/record', { method: 'POST', body: JSON.stringify({ mode: 'friends' }) });
      await fetch(base + '/api/stats/record', { method: 'POST', body: JSON.stringify({ mode: 'friends' }) });
      const disk = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.equal(disk.total, 3);
      assert.equal(disk.solo, 1);
      assert.equal(disk.friends, 2);
    });
    // A fresh server pointed at the same file restores the counters.
    await withServer({ statsFile: file }, async (srv, port, base) => {
      const loaded = await (await fetch(base + '/api/stats')).json();
      assert.equal(loaded.total, 3);
      assert.equal(loaded.solo, 1);
      assert.equal(loaded.friends, 2);
    });
    // Corrupt / negative values never crash startup and are sanitized.
    fs.writeFileSync(file, JSON.stringify({ total: 999, solo: -5, friends: '7' }));
    await withServer({ statsFile: file }, async (srv, port, base) => {
      const loaded = await (await fetch(base + '/api/stats')).json();
      assert.equal(loaded.solo, 0);
      assert.equal(loaded.friends, 7);
      assert.equal(loaded.total, 7);
    });
    fs.writeFileSync(file, '{not json');
    await withServer({ statsFile: file }, async (srv, port, base) => {
      const loaded = await (await fetch(base + '/api/stats')).json();
      assert.deepEqual({ total: loaded.total, solo: loaded.solo, friends: loaded.friends }, { total: 0, solo: 0, friends: 0 });
    });
    // The data directory is never served statically.
    await withServer({ statsFile: path.join(__dirname, '..', '..', 'data', 'stats.json') }, async (srv, port, base) => {
      const r = await fetch(base + '/data/stats.json');
      assert.ok([403, 404].includes(r.status), 'stats file must not be downloadable: ' + r.status);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('online room matches count as friends once at roundEnd and again on rematch', async () => {
  await withServer({}, async (srv, port, base) => {
    const host = await connect(port);
    const guest = await connect(port);
    try {
      const room = await createRoom(host, 'lime');
      await joinRoom(guest, room.code, 'cyan');
      // Nothing is counted while waiting in the room lobby.
      assert.equal(srv.stats().total, 0);

      await startAndPlay(srv, host, [host, guest]);
      assert.equal(srv.stats().total, 0, 'a running match must not be counted yet');

      // Fast-forward the shared simulation to roundEnd.
      srv.stepSim(140);
      const snap = srv.rooms.get(room.code).sim.snapshot();
      assert.equal(snap.state, 'roundEnd');
      assert.equal(srv.stats().friends, 1);
      assert.equal(srv.stats().solo, 0);
      assert.equal(srv.stats().total, 1);

      // Further ticks at roundEnd must not double count.
      srv.stepSim(1);
      srv.tickAll(0.016);
      assert.equal(srv.stats().friends, 1, 'roundEnd must be counted exactly once');

      // Rematch is a new match -> counted again when it finishes.
      const roomW = roomWait(host);
      const stateW = stateWait(host);
      host.send({ type: 'rematch', v: 1 });
      await Promise.all([roomW, stateW]);
      assert.equal(srv.stats().friends, 1, 'starting a rematch must not count it');
      srv.stepSim(Sim.COUNTDOWN + 0.1);
      srv.stepSim(140);
      assert.equal(srv.rooms.get(room.code).sim.snapshot().state, 'roundEnd');
      assert.equal(srv.stats().friends, 2);
      assert.equal(srv.stats().total, 2);

      // API reflects the online counts and solo adds on top.
      const before = await (await fetch(base + '/api/stats')).json();
      assert.equal(before.friends, 2);
      const solo = await (await fetch(base + '/api/stats/record', {
        method: 'POST', body: JSON.stringify({ mode: 'solo' })
      })).json();
      assert.equal(solo.solo, 1);
      assert.equal(solo.friends, 2);
      assert.equal(solo.total, 3);
    } finally {
      await host.close();
      await guest.close();
    }
  });
});

test('test-only advance action counts a finished online match once', async () => {
  await withServer({}, async (srv, port) => {
    const host = await connect(port);
    try {
      const room = await createRoom(host, 'lime');
      const roomW = roomWait(host);
      const stateW = stateWait(host);
      host.send({ type: 'start', v: 1 });
      await Promise.all([roomW, stateW]);
      const advW = stateWait(host);
      host.send({ type: 'test', v: 1, action: 'advance', seconds: 140 });
      await advW;
      assert.equal(srv.rooms.get(room.code).sim.snapshot().state, 'roundEnd');
      assert.equal(srv.stats().friends, 1);
      const again = stateWait(host);
      host.send({ type: 'test', v: 1, action: 'advance', seconds: 5 });
      await again;
      assert.equal(srv.stats().friends, 1);
    } finally {
      await host.close();
    }
  });
});
