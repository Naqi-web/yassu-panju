#!/usr/bin/env node
/**
 * Plays a full simulated match in the terminal, using only the engine.
 *
 *   npm run simulate
 *   node scripts/simulate.js --players 4 --seed 7
 *
 * Everything goes through RoomManager / Room exactly as the real server
 * will, with a fake clock so the slap timings are visible and repeatable.
 */

const { RoomManager } = require('../src/engine/RoomManager');
const { seededRandom, fakeClock } = require('../test/helpers');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? Number(process.argv[i + 1]) : fallback;
}

const playerCount = Math.min(5, Math.max(2, arg('players', 5)));
const seed = arg('seed', Date.now() % 100000);
const random = seededRandom(seed);
const clock = fakeClock(0);
const names = ['Naqi', 'Umar', 'Ibrahim', 'Moeez', 'Zara'];

const line = (s = '') => console.log(s);
const hr = () => line('-'.repeat(56));

// ---------- Lobby ----------
const mgr = new RoomManager({ random, now: clock });
const room = mgr.createRoom('socket-0', names[0]);
for (let i = 1; i < playerCount; i++) mgr.joinRoom(room.code, `socket-${i}`, names[i]);
room.roster.forEach((p) => room.setReady(p.id, true));

line(`YASSU PANJU simulation  (seed ${seed}, ${playerCount} players)`);
line(`Room code: ${room.code}`);
hr();

room.start(room.hostId);
const nameOf = (id) => room.getPlayer(id).name;
room.getState().players.forEach((p) => line(`  ${p.word.padEnd(9)} ${p.name}`));
hr();

// ---------- Counting phase ----------
while (room.phase === 'COUNTING') {
  const active = room.ring.activePlayers();
  active.forEach((p) => {
    // ~10% of the time a player "forgets" to pick and gets auto-picked
    if (random() > 0.1) room.submitPick(p.id, 1 + Math.floor(random() * 5));
  });
  if (!room.allPicked()) clock.advance(10000); // let the pick timer run out
  const r = room.resolveRound();

  const picks = r.picks
    .map((p) => `${p.name}=${p.fingers}${r.autoPicked.includes(p.playerId) ? '*' : ''}`)
    .join('  ');
  line(`Round ${r.round}: ${picks}`);
  line(`  total ${r.total}: ${r.sequence.join(' > ')}`);
  line(r.eliminatedId ? `  >> ${nameOf(r.eliminatedId)} is OUT` : `  >> nobody holds ${r.word}, pick again`);
  clock.advance(3000);
}
line('  (* = auto-picked after the 10 s timer)');
hr();

// ---------- Slap & Dodge ----------
if (room.phase === 'SLAP') {
  line(`Dodger: ${nameOf(room.dodgerId)}`);
  line(`Slap order (queue): ${room.slapQueue.toArray().map((p) => p.name).join(' > ')}`);
  line();
  while (room.phase === 'SLAP') {
    const turn = room.nextSlapTurn();
    if (!turn) break;
    clock.advance(500 + Math.floor(random() * 2000)); // slapper waits, then strikes
    const slapAt = clock();
    room.slap(turn.slapperId, slapAt);

    const roll = random();
    if (roll < 0.1) room.pull(room.dodgerId, slapAt - 50);                         // flinched early
    else if (roll < 0.85) room.pull(room.dodgerId, slapAt + 250 + Math.floor(random() * 450)); // reacts
    // else: froze, never pulled

    const res = room.resolveSlapTurn();
    const who = res.outcome === 'HIT' ? nameOf(res.slapperId) : nameOf(res.dodgerId);
    const timing = res.reactionMs != null ? `${res.reactionMs} ms` : 'no reaction';
    line(`  ${nameOf(res.slapperId).padEnd(8)} slaps -> ${res.outcome.padEnd(5)} window ${res.windowMs} ms, ${timing} (${res.reason})  +100 ${who}`);
    clock.advance(1500);
  }
  hr();
}

// ---------- Scoreboard ----------
line('SCOREBOARD');
room.getScoreboard().forEach((r) => line(`  #${r.rank}  ${r.name.padEnd(10)} ${String(r.points).padStart(4)}`));
hr();
line('Recent actions (stack, newest first):');
room.log.recent(5).forEach((e) => line(`  [${e.type}] ${e.text}`));
