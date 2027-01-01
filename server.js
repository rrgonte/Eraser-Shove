'use strict';
/* ==========================================================================
   ERASER SHOVE — single Node service: static files + WebSocket /ws + rooms.
   Only production dependency: ws. Node 18+.
   The room simulation itself lives in sim.js and is shared with the browser
   solo client; this file only owns transport, rooms and authoritative ticking.
   ========================================================================== */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');
const Sim = require('./sim.js');

const PROTOCOL_VERSION = 1;
const ROOT = __dirname;
const MAX_PAYLOAD = 4096;
const TICK_HZ = 60;
const SNAPSHOT_HZ = 25;
const HEARTBEAT_MS = 15000;
const MAX_MEMBERS = 6;

// Unambiguous room-code alphabet: uppercase letters/digits without 0, O, 1, I.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INK_IDS = new Set(Sim.INK_IDS);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm'
};

// Files/directories that are never served as static assets.
const DENY_TOP = new Set(['node_modules', 'tests', 'data', 'server.js', 'package.json', 'package-lock.json', 'run.txt']);
const STATS_VERSION = 1;

function sanitizeStats(raw) {
  const solo = Math.max(0, Math.floor(Number(raw && raw.solo) || 0));
  const friends = Math.max(0, Math.floor(Number(raw && raw.friends) || 0));
  const updatedAt = raw && typeof raw.updatedAt === 'string' ? raw.updatedAt : null;
  return { solo, friends, total: solo + friends, updatedAt };
}

function loadStatsFromFile(file) {
  if (!file) return sanitizeStats(null);
  try {
    return sanitizeStats(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (err) {
    return sanitizeStats(null);
  }
}

function persistStatsFile(file, stats) {
  if (!file) return false;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({
      v: STATS_VERSION,
      total: stats.total,
      solo: stats.solo,
      friends: stats.friends,
      updatedAt: stats.updatedAt
    }, null, 2));
    fs.renameSync(tmp, file);
    return true;
  } catch (err) {
    return false;
  }
}
const DENY_TOP_CASE = new Set(Array.from(DENY_TOP, (s) => s.toLowerCase()));

function normalizeCode(raw) {
  return String(raw == null ? '' : raw).trim().toUpperCase();
}

function isValidCodeFormat(code) {
  if (typeof code !== 'string' || code.length !== 4) return false;
  for (const ch of code) {
    if (CODE_ALPHABET.indexOf(ch) === -1) return false;
  }
  return true;
}

function codeError(code) {
  return {
    type: 'error',
    v: PROTOCOL_VERSION,
    code,
    message: 'That code doesn’t look right. Room codes use 4 letters or numbers (no 0, O, 1 or I).'
  };
}

function generateCode(rooms) {
  for (let attempt = 0; attempt < 200; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
    if (!rooms.has(code)) return code;
  }
  return null;
}

function createDeskServer(options = {}) {
  const testMode = options.testMode != null ? !!options.testMode : (process.env.ERASER_TEST === '1' || process.env.NODE_ENV === 'test');
  const manualTick = !!options.manualTick;
  const heartbeatMs = Math.max(50, Number(options.heartbeatMs) || HEARTBEAT_MS);
  const snapshotHz = Math.max(1, Math.min(60, Number(options.snapshotHz) || SNAPSHOT_HZ));
  const snapshotInterval = 1000 / snapshotHz;
  // Production rooms get fresh cryptographic seeds; test-mode servers use a
  // deterministic seed sequence so Node/browser tests can rely on fixed rounds.
  const fixedSeed = options.seed != null ? Sim.normalizeSeed(options.seed) : (testMode ? 20261231 : null);
  const fixedSnapshot = options.snapshot == null ? null : !!options.snapshot;

  /** @type {Map<string, any>} */
  const rooms = new Map();
  /** @type {Set<any>} */
  const connections = new Set();
  let joinCounter = 0;
  let seedCounter = 0;
  let nextConnId = 1;

  // Match counters. Production persists to data/stats.json (override with
  // ERASER_STATS_FILE); test-mode servers keep counters in memory unless a
  // statsFile is passed explicitly, so test runs never touch real data.
  const statsFile = options.statsFile !== undefined
    ? options.statsFile
    : (testMode ? null : (process.env.ERASER_STATS_FILE || path.join(ROOT, 'data', 'stats.json')));
  const stats = loadStatsFromFile(statsFile);

  function log(...args) {
    if (options.quiet) return;
    console.log('[desk]', ...args);
  }

  function statsView() {
    return { ok: true, total: stats.total, solo: stats.solo, friends: stats.friends, updatedAt: stats.updatedAt };
  }

  function recordMatch(kind) {
    if (kind !== 'solo' && kind !== 'friends') return statsView();
    stats[kind] += 1;
    stats.total = stats.solo + stats.friends;
    stats.updatedAt = new Date().toISOString();
    persistStatsFile(statsFile, stats);
    return statsView();
  }

  // Online matches are counted server-side the moment the room's authoritative
  // simulation reaches roundEnd, exactly once per started match (epoch).
  function countRoomMatch(room) {
    if (!room || room.phase !== 'match' || !room.sim || room.statsCounted) return;
    if (room.sim.state !== 'roundEnd') return;
    room.statsCounted = true;
    recordMatch('friends');
    log(`room ${room.code} match counted (friends total ${stats.friends})`);
  }

  function handleRecordMatch(req, res) {
    const limit = 2048;
    let size = 0;
    let aborted = false;
    const chunks = [];
    req.on('data', (chunk) => {
      if (aborted) return;
      size += chunk.length;
      if (size > limit) {
        aborted = true;
        sendJson(res, 413, { ok: false, error: 'Payload too large' });
        try { req.destroy(); } catch (err) { /* ignore */ }
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (aborted) return;
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      } catch (err) {
        sendJson(res, 400, { ok: false, error: 'Invalid JSON' });
        return;
      }
      const mode = body && body.mode;
      if (mode !== 'solo' && mode !== 'friends') {
        sendJson(res, 400, { ok: false, error: 'mode must be solo or friends' });
        return;
      }
      sendJson(res, 200, recordMatch(mode));
    });
    req.on('error', () => {
      if (aborted) return;
      aborted = true;
      try { res.destroy(); } catch (err) { /* ignore */ }
    });
  }

  // ------------------------------------------------------------------ HTTP
  function sendJson(res, status, obj, extraHeaders) {
    const body = JSON.stringify(obj);
    res.writeHead(status, Object.assign({
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }, extraHeaders || {}));
    res.end(body);
  }

  function handleHttp(req, res) {
    try {
      let url;
      try {
        url = new URL(req.url, 'http://localhost');
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }
      if (url.pathname === '/api/stats') {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { ok: false, error: 'Method Not Allowed' }, { Allow: 'GET, HEAD' });
          return;
        }
        sendJson(res, 200, statsView());
        return;
      }
      if (url.pathname === '/api/stats/record') {
        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'Method Not Allowed' }, { Allow: 'POST' });
          return;
        }
        handleRecordMatch(req, res);
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
      }
      if (url.pathname === '/health') {
        sendJson(res, 200, { ok: true });
        return;
      }
      if (url.pathname === '/ws') {
        sendJson(res, 426, { ok: false, error: 'Upgrade Required' }, { Upgrade: 'websocket' });
        return;
      }
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }
      if (pathname.indexOf('\0') !== -1) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }
      if (pathname === '/' || pathname === '/index.html') pathname = '/index.html';
      const rel = pathname.replace(/^\/+/, '');
      if (!rel) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      // Safe static file serving: resolve, require the result to stay inside
      // ROOT, reject hidden files and server/test/package files.
      const resolved = path.resolve(ROOT, rel);
      const rootPrefix = ROOT.endsWith(path.sep) ? ROOT : ROOT + path.sep;
      if (resolved !== ROOT && !resolved.startsWith(rootPrefix)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }
      const relative = path.relative(ROOT, resolved);
      const parts = relative.split(path.sep);
      if (!parts.length || parts.some((p) => !p || p === '..' || p.startsWith('.')) || DENY_TOP_CASE.has(parts[0].toLowerCase())) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      const ext = path.extname(resolved).toLowerCase();
      const type = MIME[ext];
      if (!type) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      fs.stat(resolved, (err, stat) => {
        if (err || !stat.isFile()) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not Found');
          return;
        }
        const headers = {
          'Content-Type': type,
          'Cache-Control': ext === '.html' ? 'no-cache' : 'no-cache',
          'X-Content-Type-Options': 'nosniff',
          'Accept-Ranges': 'bytes'
        };
        // Basic single-range support (video scrubbing / progressive playback).
        let start = 0;
        let end = stat.size - 1;
        let status = 200;
        const range = req.headers.range;
        if (range) {
          const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
          if (m && (m[1] !== '' || m[2] !== '')) {
            if (m[1] === '') {
              const suffix = Math.min(stat.size, parseInt(m[2], 10));
              start = stat.size - suffix;
            } else {
              start = parseInt(m[1], 10);
              if (m[2] !== '') end = Math.min(stat.size - 1, parseInt(m[2], 10));
            }
            if (!isFinite(start) || !isFinite(end) || start > end || start >= stat.size) {
              res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
              res.end();
              return;
            }
            status = 206;
            headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
          }
        }
        headers['Content-Length'] = end - start + 1;
        res.writeHead(status, headers);
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        const stream = fs.createReadStream(resolved, { start, end });
        stream.on('error', () => {
          try { res.destroy(); } catch (err) { /* ignore */ }
        });
        stream.pipe(res);
      });
    } catch (err) {
      try {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Internal Server Error');
      } catch (err2) { /* ignore */ }
    }
  }

  // ------------------------------------------------------------------ rooms
  function roomMembersByInk(room) {
    const map = new Map();
    for (const m of room.members.values()) map.set(m.ink, m);
    return map;
  }

  function firstFreeInk(room) {
    const used = new Set(Array.from(room.members.values(), (m) => m.ink));
    for (const ink of Sim.INK_IDS) if (!used.has(ink)) return ink;
    return null;
  }

  function inkTakenByOther(room, ink, connId) {
    for (const m of room.members.values()) {
      if (m.ink === ink && m.id !== connId) return true;
    }
    return false;
  }

  function roomView(room, forConn) {
    const byInk = roomMembersByInk(room);
    return {
      code: room.code,
      phase: room.phase,
      hostId: room.hostId,
      youClientId: forConn.id,
      youInk: forConn.ink,
      canStart: forConn.id === room.hostId && room.phase === 'lobby',
      maxPlayers: MAX_MEMBERS,
      players: room.members.size,
      seats: Sim.INKS.map((ink) => {
        const occ = byInk.get(ink.id) || null;
        return {
          ink: ink.id,
          name: ink.name,
          color: ink.color,
          dark: ink.dark,
          light: ink.light,
          clientId: occ ? occ.id : null,
          occupied: !!occ,
          isHost: !!occ && occ.id === room.hostId,
          isYou: !!occ && occ.id === forConn.id
        };
      })
    };
  }

  function send(conn, obj) {
    if (!conn || !conn.ws || conn.ws.readyState !== WebSocket.OPEN) return false;
    try {
      conn.ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
      return true;
    } catch (err) {
      return false;
    }
  }

  function sendError(conn, code, message) {
    send(conn, { type: 'error', v: PROTOCOL_VERSION, code, message });
  }

  function broadcastRoom(room) {
    for (const m of room.members.values()) {
      send(m, { type: 'room', v: PROTOCOL_VERSION, room: roomView(room, m) });
    }
  }

  function nextSeed(room) {
    if (fixedSeed != null) return (fixedSeed + (seedCounter++)) >>> 0;
    seedCounter++;
    return crypto.randomInt(1, 0x7fffffff);
  }

  function broadcastState(room, opts = {}) {
    if (!room || room.phase !== 'match' || !room.sim) return;
    const snapshot = room.sim.snapshot();
    const events = opts.dropEvents ? (room.sim.drainEvents(), []) : room.sim.drainEvents();
    const msg = JSON.stringify({
      type: 'state',
      v: PROTOCOL_VERSION,
      epoch: room.epoch,
      seq: ++room.seq,
      snapshot,
      events
    });
    for (const m of room.members.values()) send(m, msg);
  }

  function destroyRoom(room, why) {
    if (rooms.get(room.code) === room) rooms.delete(room.code);
    room.sim = null;
    room.members.clear();
    if (why) log(`room ${room.code} closed (${why})`);
  }

  function migrateHost(room) {
    let next = null;
    for (const m of room.members.values()) {
      if (!next || m.joinOrder < next.joinOrder) next = m;
    }
    room.hostId = next ? next.id : null;
  }

  // Remove a member from their room. Used by `leave` and by socket close.
  function removeMember(conn, why) {
    const room = conn.room;
    if (!room) return;
    conn.room = null;
    const ink = conn.ink;
    const wasHost = room.hostId === conn.id;
    room.members.delete(conn.id);
    conn.ink = null;
    if (room.members.size === 0) {
      destroyRoom(room, why || 'empty');
      return;
    }
    if (wasHost) migrateHost(room);
    // During a match a leaving human's Ink seat becomes a bot immediately, so
    // there are always six erasers and the round finishes normally.
    if (room.phase === 'match' && room.sim && ink) {
      room.sim.setController(ink, 'bot');
    }
    broadcastRoom(room);
  }

  function startMatchInRoom(room) {
    const humans = [];
    for (const ink of Sim.INK_IDS) {
      const m = Array.from(room.members.values()).find((c) => c.ink === ink);
      if (m) humans.push(ink);
    }
    const seed = nextSeed(room);
    room.sim = Sim.createSim({ seed });
    room.sim.startMatch({ humans, seed });
    room.phase = 'match';
    room.epoch = (room.epoch || 0) + 1;
    room.seq = 0;
    room.statsCounted = false;
    room.lastBroadcast = performance.now();
    broadcastRoom(room);
    // First state message immediately carries the 3s countdown for everyone.
    broadcastState(room);
  }

  // ------------------------------------------------------------------ WebSocket
  function rateLimit(conn) {
    const now = performance.now();
    const elapsed = Math.max(0, (now - conn.tokensAt) / 1000);
    conn.tokensAt = now;
    conn.tokens = Math.min(conn.burst, conn.tokens + elapsed * conn.refill);
    if (conn.tokens < 1) {
      conn.strikes = (conn.strikes || 0) + 1;
      if (conn.strikes === 1) sendError(conn, 'rate_limit', 'Slow down — too many messages.');
      if (conn.strikes > 8) {
        try { conn.ws.close(1008, 'rate limit'); } catch (err) { /* ignore */ }
        return false;
      }
      return false;
    }
    conn.tokens -= 1;
    return true;
  }

  function parseMessage(conn, raw) {
    let msg;
    try {
      const text = typeof raw === 'string' ? raw : raw.toString('utf8');
      if (text.length > MAX_PAYLOAD) return null;
      msg = JSON.parse(text);
    } catch (err) {
      sendError(conn, 'bad_message', 'Invalid message format.');
      return null;
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.type !== 'string') {
      sendError(conn, 'bad_message', 'Invalid message format.');
      return null;
    }
    return msg;
  }

  const VERSIONED = new Set(['create', 'join', 'selectInk', 'start', 'rematch', 'toLobby', 'input', 'leave', 'ping']);

  function validateVersion(conn, msg) {
    if (!VERSIONED.has(msg.type)) return true;
    if (msg.v !== PROTOCOL_VERSION) {
      sendError(conn, 'version', `Client version mismatch (desk protocol v${PROTOCOL_VERSION}). Reload the page to update.`);
      return false;
    }
    return true;
  }

  function handleCreate(conn, msg) {
    if (conn.room) {
      sendError(conn, 'in_room', 'You are already in a room. Leave it first.');
      return;
    }
    let code = null;
    try {
      code = generateCode(rooms);
    } catch (err) {
      code = null;
    }
    if (!code) {
      sendError(conn, 'server_busy', 'Could not create a room right now. Please try again.');
      return;
    }
    const requested = typeof msg.ink === 'string' && INK_IDS.has(msg.ink) ? msg.ink : null;
    const room = {
      code,
      hostId: conn.id,
      members: new Map(),
      phase: 'lobby',
      sim: null,
      seq: 0,
      epoch: 0,
      createdAt: Date.now()
    };
    rooms.set(code, room);
    conn.joinOrder = ++joinCounter;
    conn.ink = requested || Sim.INK_IDS[0];
    conn.room = room;
    room.members.set(conn.id, conn);
    log(`room ${code} created by ${conn.id.slice(0, 6)} as ${conn.ink}`);
    broadcastRoom(room);
  }

  function handleJoin(conn, msg) {
    if (conn.room) {
      sendError(conn, 'in_room', 'You are already in a room. Leave it first.');
      return;
    }
    const code = normalizeCode(msg.code);
    if (!isValidCodeFormat(code)) {
      send(conn, codeError('bad_code'));
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      sendError(conn, 'not_found', `No room found with code ${code}. Check the code or create a new room.`);
      return;
    }
    if (room.phase !== 'lobby') {
      sendError(conn, 'in_progress', 'That room’s match is already in progress. Try again when it returns to the room lobby.');
      return;
    }
    if (room.members.size >= MAX_MEMBERS) {
      sendError(conn, 'full', 'That room is full (6 of 6 players). Try another code or create a new room.');
      return;
    }
    const requested = typeof msg.ink === 'string' && INK_IDS.has(msg.ink) ? msg.ink : null;
    let ink = requested && !inkTakenByOther(room, requested, conn.id) ? requested : firstFreeInk(room);
    if (!ink) {
      sendError(conn, 'full', 'That room is full (6 of 6 players). Try another code or create a new room.');
      return;
    }
    const reassigned = !!requested && ink !== requested;
    const requestedName = requested ? Sim.INKS_BY_ID[requested].name : null;
    const inkName = Sim.INKS_BY_ID[ink].name;
    conn.joinOrder = ++joinCounter;
    conn.ink = ink;
    conn.room = room;
    room.members.set(conn.id, conn);
    log(`room ${code}: ${conn.id.slice(0, 6)} joined as ${ink}`);
    if (reassigned) {
      send(conn, {
        type: 'notice',
        v: PROTOCOL_VERSION,
        code: 'ink_taken',
        message: `${requestedName} was already taken, so you’re playing as ${inkName}.`
      });
    }
    broadcastRoom(room);
  }

  function handleSelectInk(conn, msg) {
    const room = conn.room;
    if (!room) {
      sendError(conn, 'no_room', 'Join or create a room first.');
      return;
    }
    if (room.phase !== 'lobby') {
      sendError(conn, 'in_progress', 'Inks are locked once the match starts.');
      return;
    }
    const ink = msg.ink;
    if (typeof ink !== 'string' || !INK_IDS.has(ink)) {
      sendError(conn, 'bad_ink', 'That Ink does not exist. Pick one of the six Inks.');
      return;
    }
    if (conn.ink === ink) {
      broadcastRoom(room);
      return;
    }
    if (inkTakenByOther(room, ink, conn.id)) {
      const name = Sim.INKS_BY_ID[ink].name;
      sendError(conn, 'ink_taken', `${name} was just taken. Pick another Ink.`);
      // Refresh this client's seat grid with authoritative ownership.
      send(conn, { type: 'room', v: PROTOCOL_VERSION, room: roomView(room, conn) });
      return;
    }
    conn.ink = ink;
    broadcastRoom(room);
  }

  function handleStart(conn) {
    const room = conn.room;
    if (!room) {
      sendError(conn, 'no_room', 'Join or create a room first.');
      return;
    }
    if (conn.id !== room.hostId) {
      sendError(conn, 'not_host', 'Only the host can start the match.');
      return;
    }
    if (room.phase !== 'lobby') {
      sendError(conn, 'bad_state', 'The match is already running.');
      return;
    }
    startMatchInRoom(room);
  }

  function handleRematch(conn) {
    const room = conn.room;
    if (!room) {
      sendError(conn, 'no_room', 'Join or create a room first.');
      return;
    }
    if (conn.id !== room.hostId) {
      sendError(conn, 'not_host', 'Only the host can start a rematch.');
      return;
    }
    if (room.phase !== 'match' || !room.sim || room.sim.state !== 'roundEnd') {
      sendError(conn, 'bad_state', 'A rematch can only start after the round ends.');
      return;
    }
    startMatchInRoom(room);
  }

  function handleToLobby(conn) {
    const room = conn.room;
    if (!room) {
      sendError(conn, 'no_room', 'Join or create a room first.');
      return;
    }
    if (conn.id !== room.hostId) {
      sendError(conn, 'not_host', 'Only the host can return everyone to the room lobby.');
      return;
    }
    if (room.phase !== 'match' || !room.sim || room.sim.state !== 'roundEnd') {
      sendError(conn, 'bad_state', 'Back to Room Lobby is available after the round ends.');
      return;
    }
    room.phase = 'lobby';
    room.sim = null;
    room.seq = 0;
    broadcastRoom(room);
  }

  function handleInput(conn, msg) {
    const room = conn.room;
    if (!room || room.phase !== 'match' || !room.sim || !conn.ink) return;
    // Only movement vector and a dash sequence are accepted; nothing positional.
    const x = msg.x;
    const y = msg.y;
    const dashSeq = msg.dashSeq;
    if (x !== undefined && (typeof x !== 'number' || !isFinite(x))) return;
    if (y !== undefined && (typeof y !== 'number' || !isFinite(y))) return;
    if (dashSeq !== undefined && (typeof dashSeq !== 'number' || !isFinite(dashSeq) || dashSeq < 0 || dashSeq > 1e9)) return;
    room.sim.applyInput(conn.ink, { x, y, dashSeq });
  }

  function handleLeave(conn) {
    if (!conn.room) {
      send(conn, { type: 'left', v: PROTOCOL_VERSION });
      return;
    }
    removeMember(conn, 'left');
    send(conn, { type: 'left', v: PROTOCOL_VERSION });
  }

  function handleTest(conn, msg) {
    if (!testMode) {
      sendError(conn, 'forbidden', 'Test hooks are disabled on this server.');
      return;
    }
    const room = conn.room;
    if (!room) {
      sendError(conn, 'no_room', 'Join or create a room first.');
      return;
    }
    if (msg.action === 'advance') {
      if (room.phase !== 'match' || !room.sim) {
        sendError(conn, 'bad_state', 'No match is running.');
        return;
      }
      const seconds = Math.max(0, Math.min(300, Number(msg.seconds) || 0));
      room.sim.debugAdvance(seconds, { throughFinishing: true, dropEvents: true });
      room.sim.drainEvents();
      countRoomMatch(room);
      broadcastState(room);
      return;
    }
    if (msg.action === 'skip') {
      // Test-only: fast-forward the synchronized countdown without changing rules.
      if (room.phase === 'match' && room.sim && room.sim.state === 'countdown') {
        room.sim.debugSkipCountdown();
        broadcastState(room);
      }
      return;
    }
    sendError(conn, 'bad_test', 'Unknown test action.');
  }

  function handleMessage(conn, raw) {
    if (!rateLimit(conn)) return;
    const msg = parseMessage(conn, raw);
    if (!msg) return;
    if (!validateVersion(conn, msg)) return;
    switch (msg.type) {
      case 'create': handleCreate(conn, msg); break;
      case 'join': handleJoin(conn, msg); break;
      case 'selectInk': handleSelectInk(conn, msg); break;
      case 'start': handleStart(conn); break;
      case 'rematch': handleRematch(conn); break;
      case 'toLobby': handleToLobby(conn); break;
      case 'input': handleInput(conn, msg); break;
      case 'leave': handleLeave(conn); break;
      case 'ping': send(conn, { type: 'pong', v: PROTOCOL_VERSION }); break;
      case 'test': handleTest(conn, msg); break;
      default:
        sendError(conn, 'unknown_type', `Unknown message type: ${msg.type}`);
    }
  }

  function handleConnection(ws, req) {
    const conn = {
      id: crypto.randomBytes(8).toString('hex'),
      ws,
      room: null,
      ink: null,
      joinOrder: 0,
      isAlive: true,
      tokens: 240,
      burst: 240,
      refill: 140,
      tokensAt: performance.now(),
      strikes: 0,
      remote: req && req.socket ? req.socket.remoteAddress : null
    };
    connections.add(conn);
    ws.on('pong', () => { conn.isAlive = true; });
    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        sendError(conn, 'bad_message', 'Binary messages are not supported.');
        return;
      }
      try {
        handleMessage(conn, data);
      } catch (err) {
        log('message handler error:', err && err.message);
        sendError(conn, 'server_error', 'Something went wrong handling that request.');
      }
    });
    ws.on('close', () => {
      connections.delete(conn);
      if (conn.room) removeMember(conn, 'disconnect');
    });
    ws.on('error', () => { /* close handler cleans up */ });
    // Greeting with the client id is optional; room messages carry youClientId.
    send(conn, { type: 'hello', v: PROTOCOL_VERSION, protocol: PROTOCOL_VERSION });
  }

  // ------------------------------------------------------------------ ticking
  function stepRoom(room, dt) {
    if (!room || room.phase !== 'match' || !room.sim) return;
    room.sim.advance(dt);
  }

  let lastTickAt = performance.now();
  function tickAll(dtOverride) {
    const now = performance.now();
    let dt = dtOverride != null ? dtOverride : (now - lastTickAt) / 1000;
    if (dtOverride == null) lastTickAt = now;
    if (!(dt > 0)) return;
    if (dt > 0.1) dt = 0.1;
    for (const room of rooms.values()) {
      if (room.phase !== 'match' || !room.sim) continue;
      stepRoom(room, dt);
      countRoomMatch(room);
      if (now - (room.lastBroadcast || 0) >= snapshotInterval || dtOverride != null) {
        broadcastState(room, { dropEvents: room.sim.state === 'roundEnd' });
        room.lastBroadcast = now;
      }
    }
  }

  // Test helper: advance every live match by a fixed amount of simulated time
  // and broadcast a fresh snapshot. Not exposed over HTTP/WS.
  function stepSim(seconds) {
    let left = Math.max(0, Number(seconds) || 0);
    let guard = 0;
    while (left > 1e-6 && guard < 100000) {
      const dt = Math.min(Sim.STEP, left);
      left -= dt;
      guard++;
      for (const room of rooms.values()) {
        if (room.phase !== 'match' || !room.sim) continue;
        room.sim.tick(dt);
        countRoomMatch(room);
      }
    }
    for (const room of rooms.values()) {
      if (room.phase === 'match' && room.sim) broadcastState(room);
    }
  }

  function heartbeat() {
    for (const ws of wss.clients) {
      const conn = Array.from(connections).find((c) => c.ws === ws);
      if (!conn) continue;
      if (conn.isAlive === false) {
        try { ws.terminate(); } catch (err) { /* ignore */ }
        continue;
      }
      conn.isAlive = false;
      try { ws.ping(); } catch (err) { /* ignore */ }
    }
  }

  // ------------------------------------------------------------------ server
  const httpServer = http.createServer(handleHttp);
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD, perMessageDeflate: false });
  wss.on('connection', handleConnection);
  httpServer.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try {
      pathname = new URL(req.url, 'http://localhost').pathname;
    } catch (err) {
      pathname = '';
    }
    if (pathname !== '/ws') {
      try { socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n'); } catch (err) { /* ignore */ }
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  let tickTimer = null;
  let hbTimer = null;
  if (!manualTick) {
    lastTickAt = performance.now();
    tickTimer = setInterval(() => {
      try { tickAll(); } catch (err) { log('tick error:', err && err.message); }
    }, 1000 / TICK_HZ);
    hbTimer = setInterval(() => {
      try { heartbeat(); } catch (err) { /* ignore */ }
    }, heartbeatMs);
    if (tickTimer.unref) tickTimer.unref();
    if (hbTimer.unref) hbTimer.unref();
  }

  function listen(port = 8000, host = '0.0.0.0') {
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        httpServer.removeListener('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        httpServer.removeListener('error', onError);
        resolve(httpServer.address());
      };
      httpServer.once('error', onError);
      httpServer.once('listening', onListening);
      httpServer.listen(port, host);
    });
  }

  function close() {
    return new Promise((resolve) => {
      if (tickTimer) clearInterval(tickTimer);
      if (hbTimer) clearInterval(hbTimer);
      tickTimer = null;
      hbTimer = null;
      for (const ws of wss.clients) {
        try { ws.terminate(); } catch (err) { /* ignore */ }
      }
      connections.clear();
      rooms.clear();
      try {
        wss.close(() => {
          try {
            httpServer.close(() => resolve());
          } catch (err) { resolve(); }
        });
      } catch (err) { resolve(); }
      // Safety: if the HTTP server never closes (keep-alive sockets), resolve anyway.
      setTimeout(resolve, 500).unref?.();
    });
  }

  return {
    httpServer,
    wss,
    rooms,
    connections,
    testMode,
    listen,
    close,
    tickAll,
    stepSim,
    heartbeat,
    broadcastState,
    roomView,
    startMatchInRoom,
    stats: statsView,
    recordMatch
  };
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 8000;
  const host = process.env.HOST || '0.0.0.0';
  const testMode = process.env.ERASER_TEST === '1' || process.env.NODE_ENV === 'test';
  const srv = createDeskServer({ testMode });
  srv.listen(port, host).then(() => {
    console.log(`Eraser Shove server listening on http://${host}:${port} (WebSocket /ws${testMode ? ', test hooks ON' : ''})`);
  }).catch((err) => {
    console.error('Failed to start server:', err && err.message ? err.message : err);
    process.exit(1);
  });
  const shutdown = () => {
    srv.close().then(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref?.();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = {
  createDeskServer,
  PROTOCOL_VERSION,
  CODE_ALPHABET,
  MAX_PAYLOAD,
  normalizeCode,
  isValidCodeFormat
};
