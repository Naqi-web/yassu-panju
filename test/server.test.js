/**
 * Integration tests: a real server on a random port and real Socket.IO
 * clients acting as players. Timings are shortened so a full match takes
 * well under a second.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { io: connect } = require('socket.io-client');
const { createApp } = require('../server');

const FAST = { pickTimeoutMs: 300, revealDelayMs: 30, slapTurnMaxMs: 300, turnGapMs: 20, graceMs: 5, reconnectGraceMs: 80, reportWaitMs: 200 };

async function startServer(options = FAST) {
  const ctx = createApp(options);
  await new Promise((r) => ctx.server.listen(0, r));
  const url = `http://localhost:${ctx.server.address().port}`;
  const clients = [];
  return {
    ...ctx,
    url,
    async client() {
      const c = connect(url, { forceNew: true, transports: ['websocket'] });
      clients.push(c);
      await new Promise((r) => c.on('connect', r));
      return c;
    },
    async close() {
      clients.forEach((c) => c.close());
      ctx.game.close();
      ctx.io.close();
      await new Promise((r) => ctx.server.close(r));
    },
  };
}

const ask = (c, event, payload = {}) => new Promise((r) => c.emit(event, payload, r));
const next = (c, event) => new Promise((r) => c.once(event, r));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('server: lobby rules over sockets', async () => {
  const s = await startServer();
  try {
    const a = await s.client();
    const created = await ask(a, 'room:create', { name: 'Naqi', avatar: 'chai' });
    assert.equal(created.ok, true);
    assert.match(created.code, /^[A-Z2-9]{6}$/);

    const b = await s.client();
    assert.equal((await ask(b, 'room:join', { code: 'NOPE00', name: 'Umar' })).error.code, 'NO_ROOM');
    assert.equal((await ask(b, 'room:join', { code: created.code, name: 'naqi' })).error.code, 'NAME_TAKEN');
    assert.equal((await ask(b, 'room:join', { code: created.code.toLowerCase(), name: 'Umar' })).ok, true);

    // HTTP lookup used by the join form
    const info = await (await fetch(`${s.url}/api/rooms/${created.code}`)).json();
    assert.equal(info.players, 2);
    assert.deepEqual(info.takenAvatars, ['chai', 'jalebi']);
    assert.equal((await fetch(`${s.url}/api/rooms/XXXXXX`)).status, 404);

    // Only the host starts, and only when everyone is ready
    assert.equal((await ask(a, 'game:start')).error.code, 'NOT_READY');
    await ask(a, 'player:ready', { ready: true });
    await ask(b, 'player:ready', { ready: true });
    assert.equal((await ask(b, 'game:start')).error.code, 'NOT_HOST');

    const state = next(a, 'room:state');
    assert.equal((await ask(a, 'game:start')).ok, true);
    const st = await state;
    assert.equal(st.phase, 'COUNTING');
    assert.deepEqual(st.players.map((p) => p.word), ['Yassu', 'Panju']);

    // Room full: fill it in a fresh room
    const host = await s.client();
    const r2 = await ask(host, 'room:create', { name: 'P0' });
    for (let i = 1; i < 5; i++) assert.equal((await ask(await s.client(), 'room:join', { code: r2.code, name: `P${i}` })).ok, true);
    assert.equal((await ask(await s.client(), 'room:join', { code: r2.code, name: 'P5' })).error.code, 'ROOM_FULL');
  } finally {
    await s.close();
  }
});

test('server: full 3-player match over sockets', async () => {
  const s = await startServer();
  try {
    const names = ['Naqi', 'Umar', 'Ibrahim'];
    const players = [];
    for (const name of names) players.push({ name, sock: await s.client() });

    const { code } = await ask(players[0].sock, 'room:create', { name: 'Naqi' });
    for (const p of players.slice(1)) await ask(p.sock, 'room:join', { code, name: p.name });

    // Bot behaviour: always pick 1 finger; slap after 20 ms; Dodger pulls on the swing.
    for (const p of players) {
      let pickedRound = 0;
      p.sock.on('room:state', (st) => {
        const mine = st.players.find((x) => x.id === p.sock.id);
        if (st.phase === 'COUNTING' && mine.active && !mine.hasPicked && pickedRound !== st.roundNumber) {
          pickedRound = st.roundNumber;
          setTimeout(() => p.sock.emit('round:pick', { fingers: 1 }, () => {}), st.picksOpenInMs + 5);
        }
      });
      p.sock.on('slap:turn', (t) => {
        if (t.slapperId === p.sock.id) setTimeout(() => p.sock.emit('slap:hit', () => {}), 20);
      });
      p.sock.on('slap:swing', () => p.sock.emit('slap:pull', () => {}));
    }

    const rounds = [];
    players[0].sock.on('round:result', (r) => rounds.push(r));
    const slaps = [];
    players[0].sock.on('slap:result', (r) => slaps.push(r));
    const over = next(players[0].sock, 'match:over');

    for (const p of players) await ask(p.sock, 'player:ready', { ready: true });
    await ask(players[0].sock, 'game:start');
    const { scoreboard } = await over;

    // 1+1+1 = 3 -> Har (Ibrahim) out, then 1+1 = 2 -> Panju (Umar) out
    assert.deepEqual(rounds.map((r) => r.word), ['Har', 'Panju']);
    assert.equal(slaps.length, 2, 'both eliminated players slapped');
    assert.deepEqual(slaps.map((r) => r.slapperId), [players[2].sock.id, players[1].sock.id], 'FIFO slap order');
    const total = scoreboard.reduce((sum, r) => sum + r.points, 0);
    assert.equal(total, 200, 'one +100 per slap turn');

    // Rematch goes back to the lobby with points kept
    const back = next(players[0].sock, 'room:state');
    assert.equal((await ask(players[0].sock, 'game:rematch')).ok, true);
    const st = await back;
    assert.equal(st.phase, 'LOBBY');
    assert.equal(st.scoreboard.reduce((sum, r) => sum + r.points, 0), 200);
  } finally {
    await s.close();
  }
});

test('server: pick timer auto-picks for idle players', async () => {
  const s = await startServer();
  try {
    const a = await s.client();
    const b = await s.client();
    const { code } = await ask(a, 'room:create', { name: 'A' });
    await ask(b, 'room:join', { code, name: 'B' });
    await ask(a, 'player:ready');
    await ask(b, 'player:ready');
    const result = next(a, 'round:result');
    await ask(a, 'game:start');
    await ask(a, 'round:pick', { fingers: 2 }); // B never picks
    const r = await result;
    assert.deepEqual(r.autoPicked, [b.id]);
  } finally {
    await s.close();
  }
});

test('server: disconnects pass the host on and delete empty rooms', async () => {
  const s = await startServer();
  try {
    const a = await s.client();
    const b = await s.client();
    const { code } = await ask(a, 'room:create', { name: 'A' });
    await ask(b, 'room:join', { code, name: 'B' });

    // Dropped connection: seat kept and marked as reconnecting...
    let st = next(b, 'room:state');
    a.disconnect();
    st = await st;
    assert.equal(st.players.find((p) => p.name === 'A').connected, false);
    assert.equal(st.hostId, st.players[0].id);
    // ...then removed after the grace period, and the host passes on
    st = await next(b, 'room:state');
    assert.equal(st.hostId, b.id);
    assert.equal(st.players.length, 1);

    await ask(b, 'room:leave');
    await wait(20);
    assert.equal(s.game.rooms.roomCount, 0);
    assert.equal(s.game.timers.size, 0);
  } finally {
    await s.close();
  }
});

test('server: Dodger flinching early gives the slapper the point', async () => {
  const s = await startServer();
  try {
    const a = await s.client();
    const b = await s.client();
    const { code } = await ask(a, 'room:create', { name: 'A' });
    await ask(b, 'room:join', { code, name: 'B' });
    await ask(a, 'player:ready');
    await ask(b, 'player:ready');
    await ask(a, 'game:start');
    // 1 + 1 = 2 -> Panju (B) out, A is the Dodger
    const turn = next(a, 'slap:turn');
    await ask(a, 'round:pick', { fingers: 1 });
    await ask(b, 'round:pick', { fingers: 1 });
    await turn;
    const result = next(a, 'slap:result');
    await ask(a, 'slap:pull'); // pulls before B slaps
    const r = await result;
    assert.equal(r.outcome, 'HIT');
    assert.equal(r.reason, 'pulled-early');
  } finally {
    await s.close();
  }
});

test('server: a refreshed player rejoins their seat mid-match', async () => {
  const s = await startServer({ ...FAST, reconnectGraceMs: 2000, pickTimeoutMs: 2000 });
  try {
    const a = await s.client();
    const b = await s.client();
    const created = await ask(a, 'room:create', { name: 'A' });
    const joined = await ask(b, 'room:join', { code: created.code, name: 'B' });
    assert.equal(typeof joined.token, 'string');
    await ask(a, 'player:ready');
    await ask(b, 'player:ready');
    await ask(a, 'game:start');

    b.disconnect(); // "refresh"
    await wait(30);
    const b2 = await s.client();
    assert.equal((await ask(b2, 'room:rejoin', { code: created.code, playerId: joined.playerId, token: 'nope' })).error.code, 'CANT_REJOIN');
    const back = await ask(b2, 'room:rejoin', { code: created.code, playerId: joined.playerId, token: joined.token });
    assert.equal(back.ok, true);

    // The rejoined player can keep playing with their old seat
    assert.equal((await ask(b2, 'round:pick', { fingers: 1 })).ok, true);
    const result = next(a, 'round:result');
    await ask(a, 'round:pick', { fingers: 1 });
    const r = await result;
    assert.equal(r.eliminatedId, joined.playerId, '1 + 1 = 2 -> Panju (B)');
    assert.deepEqual(r.autoPicked, []);
  } finally {
    await s.close();
  }
});

test('server: Dodger device timing decides the dodge; a reported landing is a hit', async () => {
  const s = await startServer();
  try {
    const a = await s.client();
    const b = await s.client();
    const c = await s.client();
    const { code } = await ask(a, 'room:create', { name: 'A' });
    await ask(b, 'room:join', { code, name: 'B' });
    await ask(c, 'room:join', { code, name: 'C' });
    for (const x of [a, b, c]) await ask(x, 'player:ready');
    await ask(a, 'game:start');
    // 1+1+1 = 3 -> Har (C) out, then 1+1 = 2 -> Panju (B) out. A is the Dodger.
    let r = next(a, 'round:result');
    for (const x of [a, b, c]) await ask(x, 'round:pick', { fingers: 1 });
    await r;
    await wait(40);
    const turn1 = next(a, 'slap:turn');
    for (const x of [a, b]) await ask(x, 'round:pick', { fingers: 1 });
    const t1 = await turn1;
    assert.ok(t1.durationMs >= 400 && t1.durationMs <= 600, 'turn carries the window for preloading');

    // Turn 1 (C slaps): the Dodger's phone measured 120 ms -> dodge
    let swing = next(a, 'slap:swing');
    await ask(c, 'slap:hit');
    assert.equal((await swing).durationMs, t1.durationMs);
    let result = next(a, 'slap:result');
    await wait(180); // real time passes on the server too
    await ask(a, 'slap:pull', { reactionMs: 120 });
    r = await result;
    assert.equal(r.outcome, 'DODGE');
    assert.equal(r.reactionMs, 120, 'judged on the device-timed reaction, not arrival time');

    // Turn 2 (B slaps): the Dodger's phone reports the hand landed -> hit at once
    await next(a, 'slap:turn');
    swing = next(a, 'slap:swing');
    await ask(b, 'slap:hit');
    await swing;
    result = next(a, 'slap:result');
    const sent = Date.now();
    await ask(a, 'slap:landed');
    r = await result;
    assert.equal(r.outcome, 'HIT');
    assert.equal(r.reason, 'no-pull');
    assert.ok(Date.now() - sent < 150, 'no waiting for the fallback timer');
  } finally {
    await s.close();
  }
});
