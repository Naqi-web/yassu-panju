const test = require('node:test');
const assert = require('node:assert/strict');
const { countRound, losingWordIndex, chantSequence, buildChantRing } = require('../src/engine/countRound');
const { judgeSlap, randomWindow } = require('../src/engine/slapJudge');
const { Room } = require('../src/engine/Room');
const { RoomManager } = require('../src/engine/RoomManager');
const { seededRandom, fakeClock } = require('./helpers');

/* ---------------- countRound ---------------- */

test('losingWordIndex is (F - 1) mod 5', () => {
  assert.equal(losingWordIndex(1), 0);  // Yassu
  assert.equal(losingWordIndex(5), 4);  // Dolli
  assert.equal(losingWordIndex(6), 0);  // wraps to Yassu
  assert.equal(losingWordIndex(13), 2); // Har
  assert.equal(losingWordIndex(25), 4);
});

test('countRound picks the right word for every total 2..25', () => {
  const words = ['Yassu', 'Panju', 'Har', 'Kabootar', 'Dolli'];
  for (let total = 2; total <= 25; total++) {
    // split total into valid 1..5 values
    const fingers = [];
    let left = total;
    while (left > 0) { const v = Math.min(5, left); fingers.push(v); left -= v; }
    assert.equal(countRound(fingers).word, words[(total - 1) % 5], `total ${total}`);
  }
});

test('countRound returns the player holding the word, or null', () => {
  const ring = buildChantRing();
  ring.assign('Yassu', { id: 'a' });
  ring.assign('Panju', { id: 'b' });
  // 3 + 4 = 7 -> (7-1) mod 5 = 1 -> Panju
  assert.equal(countRound([3, 4], ring).player.id, 'b');
  // 1 + 2 = 3 -> Har, nobody holds it
  const r = countRound([1, 2], ring);
  assert.equal(r.word, 'Har');
  assert.equal(r.player, null);
});

test('countRound accepts a Map and rejects bad input', () => {
  assert.equal(countRound(new Map([['x', 2], ['y', 2]])).total, 4);
  assert.throws(() => countRound([0, 3]));
  assert.throws(() => countRound([6]));
  assert.throws(() => countRound([2.5]));
  assert.throws(() => countRound([]));
});

test('chantSequence lists one word per finger', () => {
  assert.deepEqual(chantSequence(7), ['Yassu', 'Panju', 'Har', 'Kabootar', 'Dolli', 'Yassu', 'Panju']);
});

/* ---------------- slap judge ---------------- */

test('judgeSlap rules', () => {
  const w = 500;
  assert.equal(judgeSlap({ slapAt: null, pullAt: null, windowMs: w }).outcome, 'DODGE');
  assert.equal(judgeSlap({ slapAt: 100, pullAt: 50, windowMs: w }).reason, 'pulled-early');
  assert.equal(judgeSlap({ slapAt: null, pullAt: 50, windowMs: w }).outcome, 'HIT'); // flinch, no slap yet
  assert.equal(judgeSlap({ slapAt: 100, pullAt: 400, windowMs: w }).outcome, 'DODGE');
  assert.equal(judgeSlap({ slapAt: 100, pullAt: 600, windowMs: w }).outcome, 'DODGE'); // exactly on the edge
  assert.equal(judgeSlap({ slapAt: 100, pullAt: 601, windowMs: w }).reason, 'too-slow');
  assert.equal(judgeSlap({ slapAt: 100, pullAt: null, windowMs: w }).reason, 'no-pull');
});

test('randomWindow stays in 400..600', () => {
  const rnd = seededRandom(7);
  for (let i = 0; i < 1000; i++) {
    const w = randomWindow(rnd);
    assert.ok(w >= 400 && w <= 600);
  }
  assert.equal(randomWindow(() => 0), 400);
  assert.equal(randomWindow(() => 0.99999), 600);
});

/* ---------------- Room ---------------- */

function lobby(n, opts) {
  const room = new Room('TEST01', opts);
  const names = ['Naqi', 'Umar', 'Ibrahim', 'Moeez', 'Ali'];
  for (let i = 0; i < n; i++) room.addPlayer(`s${i}`, names[i]);
  return room;
}
const readyAll = (room) => room.roster.forEach((p) => room.setReady(p.id, true));

test('Room lobby: host, duplicate names, full room', () => {
  const room = lobby(5);
  assert.equal(room.hostId, 's0');
  assert.throws(() => room.addPlayer('s9', 'Extra'), { code: 'ROOM_FULL' });
  const r2 = lobby(2);
  assert.throws(() => r2.addPlayer('s9', '  naqi '), { code: 'NAME_TAKEN' });
  assert.throws(() => r2.addPlayer('s9', ''), { code: 'BAD_NAME' });
});

test('Room start: needs 2+ ready players and the host', () => {
  const room = lobby(1);
  room.setReady('s0');
  assert.throws(() => room.start('s0'), { code: 'NOT_ENOUGH_PLAYERS' });
  room.addPlayer('s1', 'Umar');
  assert.throws(() => room.start('s0'), { code: 'NOT_READY' });
  room.setReady('s1');
  assert.throws(() => room.start('s1'), { code: 'NOT_HOST' });
  room.start('s0');
  assert.equal(room.phase, 'COUNTING');
  const words = room.getState().players.map((p) => p.word);
  assert.deepEqual(words, ['Yassu', 'Panju']);
});

test('Room round: eliminates the right player and queues them', () => {
  const room = lobby(3);
  readyAll(room);
  room.start('s0');
  // 2 + 2 + 1 = 5 -> Dolli, nobody (3 players hold Yassu, Panju, Har)
  room.submitPick('s0', 2); room.submitPick('s1', 2); room.submitPick('s2', 1);
  let r = room.resolveRound();
  assert.equal(r.word, 'Dolli');
  assert.equal(r.eliminatedId, null);
  assert.equal(room.roundNumber, 2);
  // 1 + 1 + 1 = 3 -> Har -> s2 out
  room.submitPick('s0', 1); room.submitPick('s1', 1); room.submitPick('s2', 1);
  r = room.resolveRound();
  assert.equal(r.eliminatedId, 's2');
  assert.deepEqual(room.slapQueue.toArray().map((p) => p.id), ['s2']);
  assert.throws(() => room.submitPick('s2', 3), { code: 'NOT_ACTIVE' });
  // 1 + 1 = 2 -> Panju -> s1 out, s0 is Dodger
  room.submitPick('s0', 1); room.submitPick('s1', 1);
  room.resolveRound();
  assert.equal(room.phase, 'SLAP');
  assert.equal(room.dodgerId, 's0');
  assert.deepEqual(room.slapQueue.toArray().map((p) => p.id), ['s2', 's1'], 'first out slaps first');
});

test('Room round: missing picks are filled randomly on timeout', () => {
  const clock = fakeClock();
  const room = lobby(2, { random: seededRandom(3), now: clock });
  readyAll(room);
  room.start('s0');
  room.submitPick('s0', 4);
  assert.equal(room.isPickTimeUp(), false);
  clock.advance(10000);
  assert.equal(room.isPickTimeUp(), true);
  const r = room.resolveRound();
  assert.deepEqual(r.autoPicked, ['s1']);
  assert.ok(r.picks.find((p) => p.playerId === 's1').fingers >= 1);
});

test('Room slap phase: scoring and finish', () => {
  const clock = fakeClock();
  const room = lobby(3, { random: () => 0.5, now: clock });
  readyAll(room);
  room.start('s0');
  // 1+1+1=3 -> Har (s2) out; then 1+1=2 -> Panju (s1) out
  ['s0', 's1', 's2'].forEach((id) => room.submitPick(id, 1)); room.resolveRound();
  ['s0', 's1'].forEach((id) => room.submitPick(id, 1)); room.resolveRound();

  // Turn 1: s2 slaps, Dodger s0 reacts in 200 ms -> dodge
  let turn = room.nextSlapTurn();
  assert.equal(turn.slapperId, 's2');
  assert.equal(turn.windowMs, 500);
  assert.throws(() => room.slap('s1'), { code: 'NOT_YOUR_TURN' });
  room.slap('s2', 1000);
  room.pull('s0', 1200);
  let res = room.resolveSlapTurn();
  assert.equal(res.outcome, 'DODGE');
  assert.equal(room.getPlayer('s0').points, 100);

  // Turn 2: s1 slaps, Dodger too slow -> hit, then the match ends
  turn = room.nextSlapTurn();
  assert.equal(turn.slapperId, 's1');
  room.slap('s1', 2000);
  room.pull('s0', 2700);
  res = room.resolveSlapTurn();
  assert.equal(res.outcome, 'HIT');
  assert.equal(room.phase, 'FINISHED');

  const board = room.getScoreboard();
  assert.deepEqual(board.map((r) => [r.name, r.points, r.rank]), [
    ['Naqi', 100, 1], ['Umar', 100, 1], ['Ibrahim', 0, 3],
  ]);

  // Rematch keeps points
  room.newMatch('s0');
  assert.equal(room.phase, 'LOBBY');
  assert.equal(room.getPlayer('s0').points, 100);
});

test('Room: pull is judged with capped latency compensation', () => {
  const mk = () => {
    const room = lobby(2, { random: () => 0 }); // window 400 ms
    readyAll(room);
    room.start('s0');
    room.submitPick('s0', 1); room.submitPick('s1', 1);
    room.resolveRound(); // 1+1=2 -> Panju (s1) out, s0 Dodger
    room.nextSlapTurn();
    room.slap('s1', 1000);
    return room;
  };
  // arrived 480 ms after the slap (too slow), but 100 ms of that was Wi-Fi -> 380 ms, dodged
  let room = mk();
  room.pull('s0', 1480, 100);
  assert.equal(room.resolveSlapTurn().outcome, 'DODGE');
  // a claimed 1000 ms delay is capped at 150 ms -> 1600 - 150 = 1450 -> still too slow
  room = mk();
  room.pull('s0', 1600, 1000);
  assert.equal(room.resolveSlapTurn().outcome, 'HIT');
  // compensation never turns a real pull into a flinch
  room = mk();
  room.pull('s0', 1050, 150);
  assert.equal(room.slapTurn.pullAt, 1000);
  assert.equal(room.resolveSlapTurn().outcome, 'DODGE');
});

test('Room: state hides the secret slap window and picks', () => {
  const room = lobby(2);
  readyAll(room);
  room.start('s0');
  room.submitPick('s0', 3);
  const state = room.getState();
  assert.equal(state.players[0].hasPicked, true);
  assert.equal(JSON.stringify(state).includes('"fingers"'), false);
});

test('Room: leaving mid-match updates the ring and can end counting', () => {
  const room = lobby(2);
  readyAll(room);
  room.start('s0');
  room.removePlayer('s1');
  assert.equal(room.ring.findByWord('Panju').player, null);
  // only s0 left, nobody to slap -> finished
  assert.equal(room.phase, 'FINISHED');
});

test('Room: host passes on when the host leaves the lobby', () => {
  const room = lobby(3);
  room.removePlayer('s0');
  assert.equal(room.hostId, 's1');
  assert.equal(room.roster.length, 2);
});

/* ---------------- RoomManager ---------------- */

test('RoomManager: create, join by code (case-insensitive), leave', () => {
  const mgr = new RoomManager({ random: seededRandom(42) });
  const room = mgr.createRoom('sockA', 'Naqi');
  assert.match(room.code, /^[A-Z2-9]{6}$/);
  assert.equal(mgr.findRoom(room.code.toLowerCase() + ' '), room);

  mgr.joinRoom(room.code, 'sockB', 'Umar');
  assert.equal(mgr.getRoomBySocket('sockB'), room);
  assert.throws(() => mgr.joinRoom('ZZZZZZ', 'sockC', 'X'), { code: 'NO_ROOM' });
  assert.throws(() => mgr.joinRoom(room.code, 'sockA', 'Again'), { code: 'ALREADY_IN_ROOM' });

  mgr.leave('sockA');
  assert.equal(room.hostId, 'sockB');
  mgr.leave('sockB');
  assert.equal(mgr.roomCount, 0, 'empty rooms are deleted');
  assert.equal(mgr.getRoomBySocket('sockB'), null);
});

test('RoomManager: codes are unique', () => {
  const mgr = new RoomManager({ random: seededRandom(1) });
  const codes = new Set();
  for (let i = 0; i < 500; i++) codes.add(mgr.createRoom(`s${i}`, 'P').code);
  assert.equal(codes.size, 500);
});

test('Room: avatars default to the first unused logo and are validated', () => {
  const room = new Room('AV0001');
  assert.equal(room.addPlayer('a', 'A').avatar, 'jalebi');
  assert.equal(room.addPlayer('b', 'B', 'chai').avatar, 'chai');
  assert.equal(room.addPlayer('c', 'C').avatar, 'samosa');
  assert.throws(() => room.addPlayer('d', 'D', 'pizza'), { code: 'BAD_AVATAR' });
  assert.equal(room.getState().players[1].avatar, 'chai');
});

test('Room: picks are closed during the animation pause after a round', () => {
  const clock = fakeClock();
  const room = lobby(3, { now: clock, pickDelayMs: 3000 });
  readyAll(room);
  room.start('s0');
  ['s0', 's1', 's2'].forEach((id) => room.submitPick(id, 2)); // total 6 -> Yassu (s0) out
  room.resolveRound();
  assert.throws(() => room.submitPick('s1', 1), { code: 'PICKS_CLOSED' });
  assert.equal(room.msUntilPickTimeout(), 13000);
  clock.advance(3000);
  room.submitPick('s1', 1);
  assert.equal(room.getState().pickMsLeft, 10000);
});

test('RoomManager: disconnect keeps the seat, rejoin needs the right token', () => {
  const mgr = new RoomManager({ random: seededRandom(5) });
  const room = mgr.createRoom('sockA', 'Naqi');
  mgr.joinRoom(room.code, 'sockB', 'Umar');
  const token = room.getPlayer('sockA').token;
  assert.equal(typeof token, 'string');
  assert.equal(JSON.stringify(room.getState()).includes(token), false, 'token never sent to clients');

  mgr.disconnect('sockA');
  assert.equal(room.getPlayer('sockA').connected, false);
  assert.equal(room.roster.length, 2, 'still seated');

  assert.throws(() => mgr.rejoin(room.code, 'sockA', 'wrong', 'sockA2'), { code: 'CANT_REJOIN' });
  mgr.rejoin(room.code, 'sockA', token, 'sockA2');
  assert.equal(room.getPlayer('sockA').connected, true);
  assert.deepEqual(mgr.getEntry('sockA2'), { code: room.code, playerId: 'sockA' });

  // Gone for longer than the grace period -> removed, host passes on
  mgr.disconnect('sockA2');
  mgr.dropIfStillAway(room.code, 'sockA');
  assert.equal(room.roster.length, 1);
  assert.equal(room.hostId, 'sockB');
});

test('Room: pullWithReaction uses the device-timed reaction, checked by the server', () => {
  const mk = () => {
    const room = lobby(2, { random: () => 0 }); // window 400 ms
    readyAll(room);
    room.start('s0');
    room.submitPick('s0', 1); room.submitPick('s1', 1);
    room.resolveRound(); // s0 is the Dodger
    room.nextSlapTurn();
    room.slap('s1', 1000);
    return room;
  };
  // arrived late over slow Wi-Fi (900 ms after the slap) but reacted in 300 ms on the phone -> dodge
  let room = mk();
  room.pullWithReaction('s0', 300, 1900);
  assert.equal(room.resolveSlapTurn().outcome, 'DODGE');
  // reacted in 450 ms -> too slow for a 400 ms window
  room = mk();
  room.pullWithReaction('s0', 450, 1500);
  assert.equal(room.resolveSlapTurn().reason, 'too-slow');
  // can't be negative, can't exceed real elapsed time
  room = mk();
  room.pullWithReaction('s0', -50, 1200);
  assert.equal(room.slapTurn.pullAt, 1000);
  room = mk();
  room.pullWithReaction('s0', 5000, 1200);
  assert.equal(room.slapTurn.pullAt, 1200);
});
