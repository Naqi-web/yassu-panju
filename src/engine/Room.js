/**
 * Room: one game room and its full match state machine.
 * -----------------------------------------------------
 *
 *   LOBBY --start()--> COUNTING --(1 player left)--> SLAP --(queue empty)--> FINISHED
 *     ^                                                                        |
 *     +------------------------------ newMatch() ------------------------------+
 *
 * Data structures used here:
 *   roster      DynamicArray  players in seat (join) order
 *   ring        CircularLinkedList  5 chant words -> player or null
 *   slapQueue   Queue         eliminated players, in elimination order
 *   log         Stack         action history, newest on top
 *   picks       Map           playerId -> fingers for the current round
 *
 * The Room never touches sockets or real timers. The server layer (Phase 2)
 * calls these methods and broadcasts getState(). Time and randomness are
 * injected so tests and the simulation are repeatable.
 */

const C = require('./constants');
const { DynamicArray } = require('../ds/DynamicArray');
const { Queue } = require('../ds/Queue');
const { Stack } = require('../ds/Stack');
const { countRound, buildChantRing, isValidFingers } = require('./countRound');
const { judgeSlap, randomWindow, OUTCOMES } = require('./slapJudge');

const { PHASES } = C;

class GameError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // machine-readable, e.g. 'ROOM_FULL'
  }
}

class Room {
  /**
   * @param {string} code  6-character room code
   * @param {object} [opts]
   * @param {() => number} [opts.random]  returns [0, 1), default Math.random
   * @param {() => number} [opts.now]     returns ms timestamp, default Date.now
   * @param {number} [opts.pickTimeoutMs] how long players have to pick (default 10 s)
   * @param {number} [opts.pickDelayMs]   pause before picks open each round, so the
   *        counting animation can play first (default 0)
   */
  constructor(code, opts = {}) {
    this.code = code;
    this.random = opts.random || Math.random;
    this.now = opts.now || Date.now;
    this.pickTimeoutMs = opts.pickTimeoutMs ?? C.PICK_TIMEOUT_MS;
    this.pickDelayMs = opts.pickDelayMs ?? 0;

    this.roster = new DynamicArray(C.MAX_PLAYERS);
    this.ring = buildChantRing();
    this.slapQueue = new Queue();
    this.log = new Stack(C.LOG_LIMIT);
    this.picks = new Map();

    this.phase = PHASES.LOBBY;
    this.hostId = null;
    this.matchNumber = 0;
    this.roundNumber = 0;
    this.roundStartedAt = null;
    this.picksOpenAt = null; // picks are refused before this time (animation pause)
    this.lastRound = null;   // result of the most recent counting round
    this.dodgerId = null;
    this.slapTurn = null;    // { slapperId, windowMs, startedAt, slapAt, pullAt }
    this.slapResults = [];   // history of this match's slap turns
  }

  /* ------------------------------------------------------------------ *
   *  Lobby                                                              *
   * ------------------------------------------------------------------ */

  /**
   * Add a player. Validates the name and does a linear search over the
   * roster for duplicates (case-insensitive). O(n), n <= 5.
   */
  addPlayer(id, rawName, avatar) {
    this._requirePhase(PHASES.LOBBY, 'Players can only join in the lobby');
    if (this.roster.length >= C.MAX_PLAYERS) throw new GameError('ROOM_FULL', 'Room is full (5 players max)');
    if (this.getPlayer(id)) throw new GameError('ALREADY_JOINED', 'Already in this room');

    const name = String(rawName || '').trim();
    if (!name) throw new GameError('BAD_NAME', 'Name cannot be empty');
    if (name.length > C.MAX_NAME_LENGTH) throw new GameError('BAD_NAME', `Name must be ${C.MAX_NAME_LENGTH} characters or less`);
    if (this.isNameTaken(name)) throw new GameError('NAME_TAKEN', `The name "${name}" is already taken in this room`);

    // Logo: must be one of the allowed avatars. If none is given, take the first unused one.
    if (avatar === undefined || avatar === null || avatar === '') {
      avatar = C.AVATARS.find((a) => this.roster.findIndex((p) => p.avatar === a) === -1) || C.AVATARS[0];
    }
    if (!C.AVATARS.includes(avatar)) throw new GameError('BAD_AVATAR', 'Pick one of the logos');

    // connected: has a live socket right now. left: gone for good (only set mid-match).
    const player = { id, name, avatar, ready: false, points: 0, active: false, connected: true, left: false };
    this.roster.push(player);
    if (this.hostId === null) this.hostId = id;
    this._log('join', `${name} joined the room`, { playerId: id });
    return player;
  }

  /** Linear search for a duplicate name. O(n). */
  isNameTaken(name) {
    const target = name.trim().toLowerCase();
    return this.roster.findIndex((p) => p.name.toLowerCase() === target) !== -1;
  }

  /** Linear search by id. O(n). */
  getPlayer(id) {
    return this.roster.find((p) => p.id === id);
  }

  setReady(id, ready = true) {
    this._requirePhase(PHASES.LOBBY, 'Ready only applies in the lobby');
    const p = this._requirePlayer(id);
    p.ready = Boolean(ready);
    this._log('ready', `${p.name} is ${p.ready ? 'ready' : 'not ready'}`, { playerId: id });
    return p;
  }

  canStart() {
    if (this.phase !== PHASES.LOBBY) return false;
    if (this.roster.length < C.MIN_PLAYERS) return false;
    return this.roster.findIndex((p) => !p.ready) === -1;
  }

  /**
   * Remove a player (left the page / disconnected).
   * - In the lobby they are removed from the roster.
   * - Mid-match they stay on the roster (so their points still show) but are
   *   taken out of the ring and the slap queue. That can end a phase early.
   * The host role passes to the next player in seat order.
   */
  removePlayer(id) {
    const index = this.roster.findIndex((p) => p.id === id);
    if (index === -1) return null;
    const player = this.roster.get(index);

    if (this.phase === PHASES.LOBBY || this.phase === PHASES.FINISHED) {
      this.roster.removeAt(index);
    } else {
      player.connected = false;
      player.left = true;
      player.active = false;
      this.ring.clearPlayer(id);
      this.slapQueue.remove((p) => p.id === id);
      this.picks.delete(id);
    }
    this._log('leave', `${player.name} left the room`, { playerId: id });

    if (this.hostId === id) {
      const next = this.roster.find((p) => !p.left && p.id !== id);
      this.hostId = next ? next.id : null;
      if (next) this._log('host', `${next.name} is now the host`, { playerId: next.id });
    }

    this._afterPlayerLeft(id);
    return player;
  }

  /**
   * A player's connection dropped or came back (phone locked, page refreshed).
   * They keep their seat; the server removes them only if they stay away
   * longer than the reconnect grace period. O(n).
   */
  setConnected(id, connected) {
    const p = this.getPlayer(id);
    if (!p || p.left || p.connected === connected) return p || null;
    p.connected = connected;
    this._log(connected ? 'back' : 'away', connected ? `${p.name} is back` : `${p.name} lost connection...`, { playerId: id });
    return p;
  }

  /** True when nobody is left who could still play (room can be deleted). */
  isAbandoned() {
    return this.roster.findIndex((p) => !p.left) === -1;
  }

  _afterPlayerLeft(id) {
    if (this.phase === PHASES.COUNTING) {
      if (this.ring.activePlayers().length <= 1) this._beginSlapPhase();
    } else if (this.phase === PHASES.SLAP) {
      if (id === this.dodgerId) {
        // No Dodger, no mini game. End the match.
        this._finish('The Dodger left');
      } else if (this.slapTurn && this.slapTurn.slapperId === id) {
        this.slapTurn = null; // their turn is skipped; server calls nextSlapTurn()
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  Counting phase                                                     *
   * ------------------------------------------------------------------ */

  /**
   * Host starts the match. Words are handed out in seat order:
   * seat 1 = Yassu, seat 2 = Panju, ... O(n).
   */
  start(byId) {
    this._requirePhase(PHASES.LOBBY, 'Match already started');
    if (byId !== undefined && byId !== this.hostId) throw new GameError('NOT_HOST', 'Only the host can start');
    if (this.roster.length < C.MIN_PLAYERS) throw new GameError('NOT_ENOUGH_PLAYERS', 'Need at least 2 players');
    if (!this.canStart()) throw new GameError('NOT_READY', 'Everyone must be ready');

    this.matchNumber++;
    this.ring.clearAll();
    this.slapQueue.clear();
    this.slapResults = [];
    this.dodgerId = null;
    this.slapTurn = null;
    this.lastRound = null;
    this.roundNumber = 0;

    this.roster.forEach((p, i) => {
      p.active = true;
      this.ring.assign(C.CHANT_WORDS[i], p);
    });

    this.phase = PHASES.COUNTING;
    this._log('start', `Match ${this.matchNumber} started with ${this.roster.length} players`);
    this._startRound();
  }

  _startRound() {
    this.roundNumber++;
    this.picks.clear();
    this.roundStartedAt = this.now();
    // Round 1 opens at once; later rounds wait for the counting animation.
    this.picksOpenAt = this.roundStartedAt + (this.roundNumber === 1 ? 0 : this.pickDelayMs);
  }

  /** A player picks 1..5 fingers. They may change it until the round resolves. */
  submitPick(id, fingers) {
    this._requirePhase(PHASES.COUNTING, 'Not picking right now');
    const p = this._requirePlayer(id);
    if (!p.active) throw new GameError('NOT_ACTIVE', 'You are already out this match');
    if (this.now() < this.picksOpenAt) throw new GameError('PICKS_CLOSED', 'Wait for the count to finish');
    const n = Number(fingers);
    if (!isValidFingers(n)) throw new GameError('BAD_PICK', 'Pick a number from 1 to 5');
    this.picks.set(id, n);
    return { allPicked: this.allPicked() };
  }

  /** True when every active player has picked. O(n). */
  allPicked() {
    return this.ring.activePlayers().every((p) => this.picks.has(p.id));
  }

  /** Has the 10 s pick timer run out? The server polls or schedules this. */
  isPickTimeUp() {
    return this.phase === PHASES.COUNTING && this.now() - this.picksOpenAt >= this.pickTimeoutMs;
  }

  /** ms from now until the pick timer runs out (counts the animation pause too). */
  msUntilPickTimeout() {
    return Math.max(0, this.picksOpenAt + this.pickTimeoutMs - this.now());
  }

  /**
   * Resolve the round: fill missing picks randomly, count, eliminate.
   * Call when allPicked() or isPickTimeUp().
   * @returns round result (also stored in this.lastRound)
   */
  resolveRound() {
    this._requirePhase(PHASES.COUNTING, 'No round to resolve');
    const active = this.ring.activePlayers();

    const autoPicked = [];
    for (const p of active) {
      if (!this.picks.has(p.id)) {
        const n = 1 + Math.floor(this.random() * C.MAX_FINGERS);
        this.picks.set(p.id, n);
        autoPicked.push(p.id);
      }
    }

    // Only the picks of active players count, in ring order.
    const fingers = active.map((p) => this.picks.get(p.id));
    const result = countRound(fingers, this.ring);
    const eliminated = result.player;

    const summary = {
      round: this.roundNumber,
      picks: active.map((p) => ({ playerId: p.id, name: p.name, fingers: this.picks.get(p.id) })),
      autoPicked,
      total: result.total,
      word: result.word,
      sequence: result.sequence,
      eliminatedId: eliminated ? eliminated.id : null,
    };

    this._log(
      'count',
      `Round ${this.roundNumber}: total ${result.total}, lands on ${result.word}`,
      { total: result.total, word: result.word }
    );

    if (eliminated) {
      eliminated.active = false;
      this.ring.clearPlayer(eliminated.id);   // node stays, now null
      this.slapQueue.enqueue(eliminated);     // FIFO: first out slaps first
      this._log('out', `${eliminated.name} (${result.word}) is out`, { playerId: eliminated.id });
    } else {
      this._log('safe', `Nobody holds ${result.word}, pick again`);
    }

    this.lastRound = summary;

    if (this.ring.activePlayers().length <= 1) this._beginSlapPhase();
    else this._startRound();

    return summary;
  }

  /* ------------------------------------------------------------------ *
   *  Slap & Dodge phase                                                 *
   * ------------------------------------------------------------------ */

  _beginSlapPhase() {
    const [dodger] = this.ring.activePlayers();
    this.phase = PHASES.SLAP;
    this.dodgerId = dodger ? dodger.id : null;
    this.slapTurn = null;
    if (!dodger) return this._finish('No Dodger left');
    this._log('dodger', `${dodger.name} is the Dodger! Slap order: ${this.slapQueue.toArray().map((p) => p.name).join(', ')}`,
      { playerId: dodger.id });
    if (this.slapQueue.isEmpty()) this._finish('Nobody left to slap');
  }

  /**
   * Dequeue the next slapper and open a turn with a random 400-600 ms window.
   * Skips players who left the match. Returns the turn, or null if the match ended.
   */
  nextSlapTurn() {
    this._requirePhase(PHASES.SLAP, 'Not in the slap phase');
    if (this.slapTurn) throw new GameError('TURN_OPEN', 'Resolve the current slap first');

    let slapper = this.slapQueue.dequeue();
    while (slapper && slapper.left) slapper = this.slapQueue.dequeue();
    if (!slapper) {
      this._finish('Every slapper has had a turn');
      return null;
    }

    this.slapTurn = {
      slapperId: slapper.id,
      windowMs: randomWindow(this.random),
      startedAt: this.now(),
      slapAt: null,
      pullAt: null,
    };
    this._log('turn', `${slapper.name} is lining up a slap`, { playerId: slapper.id });
    return { ...this.slapTurn };
  }

  /** Slapper hits. `at` defaults to the server clock. Only the first press counts. */
  slap(id, at = this.now()) {
    const turn = this._requireTurn();
    if (id !== turn.slapperId) throw new GameError('NOT_YOUR_TURN', 'It is not your turn to slap');
    if (turn.slapAt === null) turn.slapAt = at;
    return { ...turn };
  }

  /**
   * Dodger pulls the hand away. Only the first press counts.
   *
   * Latency compensation: the Dodger saw the swing late (server -> phone) and
   * their pull arrived late (phone -> server), so a fair reaction time is the
   * server time minus the Dodger's round-trip time. The discount is capped at
   * MAX_LATENCY_COMP_MS so a cheater can't fake a huge delay, and it never
   * moves a pull to before the slap (that would turn a dodge into a flinch).
   * O(1).
   */
  pull(id, at = this.now(), latencyMs = 0) {
    const turn = this._requireTurn();
    if (id !== this.dodgerId) throw new GameError('NOT_DODGER', 'Only the Dodger can pull');
    if (turn.pullAt === null) {
      let t = at;
      if (turn.slapAt !== null && at >= turn.slapAt) {
        const comp = Math.max(0, Math.min(latencyMs || 0, C.MAX_LATENCY_COMP_MS));
        t = Math.max(turn.slapAt, at - comp);
      }
      turn.pullAt = t;
    }
    return { ...turn };
  }

  /**
   * Dodger pulls, timed ON THEIR OWN DEVICE: reactionMs is the time from when
   * the swing started on their screen to their tap. Network delay is not in
   * that number, so a slow connection doesn't cost the Dodger anything.
   *
   * The server still checks it: the reaction can't be longer than the time
   * that has really passed on the server since the slap (so nobody can claim
   * to be slower than possible), and can't be negative. O(1).
   */
  pullWithReaction(id, reactionMs, at = this.now()) {
    const turn = this._requireTurn();
    if (id !== this.dodgerId) throw new GameError('NOT_DODGER', 'Only the Dodger can pull');
    if (turn.pullAt !== null) return { ...turn };
    if (turn.slapAt === null) {
      turn.pullAt = at; // pulled before any slap: flinch
    } else {
      const elapsed = Math.max(0, at - turn.slapAt);
      const r = Math.max(0, Math.min(Number(reactionMs) || 0, elapsed));
      turn.pullAt = turn.slapAt + r;
    }
    return { ...turn };
  }

  /**
   * Judge the open turn and award +100 to the winner.
   * The server calls this once the window after the slap has passed
   * (or after a max turn time if the slapper never slaps).
   */
  resolveSlapTurn() {
    const turn = this._requireTurn();
    const verdict = judgeSlap(turn);
    const slapper = this.getPlayer(turn.slapperId);
    const dodger = this.getPlayer(this.dodgerId);
    const winner = verdict.outcome === OUTCOMES.HIT ? slapper : dodger;
    winner.points += C.POINTS_PER_WIN;

    const result = {
      slapperId: slapper.id,
      dodgerId: dodger.id,
      windowMs: turn.windowMs,
      ...verdict,
      winnerId: winner.id,
      pointsAwarded: C.POINTS_PER_WIN,
    };
    this.slapResults.push(result);
    this.slapTurn = null;

    const text = verdict.outcome === OUTCOMES.HIT
      ? `${slapper.name} slapped ${dodger.name}! +${C.POINTS_PER_WIN} (${verdict.reason})`
      : `${dodger.name} dodged ${slapper.name}! +${C.POINTS_PER_WIN} (${verdict.reason})`;
    this._log(verdict.outcome === OUTCOMES.HIT ? 'hit' : 'dodge', text, result);

    if (this.slapQueue.isEmpty()) this._finish('Every slapper has had a turn');
    return result;
  }

  /* ------------------------------------------------------------------ *
   *  End of match / scoreboard                                          *
   * ------------------------------------------------------------------ */

  _finish(reason) {
    this.phase = PHASES.FINISHED;
    this.slapTurn = null;
    this._log('finish', `Match ${this.matchNumber} over: ${reason}`);
  }

  /**
   * Scoreboard: roster copied into a new DynamicArray and merge-sorted by
   * points (desc), ties broken by name. O(n log n).
   */
  getScoreboard() {
    const sorted = this.roster.sorted((a, b) => b.points - a.points || a.name.localeCompare(b.name));
    let rank = 0;
    let prevPoints = null;
    return sorted.toArray().map((p, i) => {
      if (p.points !== prevPoints) { rank = i + 1; prevPoints = p.points; }
      return { rank, id: p.id, name: p.name, points: p.points };
    });
  }

  /** Back to the lobby for a rematch. Points carry over (running scoreboard). */
  newMatch(byId) {
    this._requirePhase(PHASES.FINISHED, 'The current match is not over');
    if (byId !== undefined && byId !== this.hostId) throw new GameError('NOT_HOST', 'Only the host can start a rematch');
    // Drop anyone who left during the match. Walk backwards so removeAt is safe.
    for (let i = this.roster.length - 1; i >= 0; i--) {
      if (this.roster.get(i).left) this.roster.removeAt(i);
    }
    this.roster.forEach((p) => { p.ready = false; p.active = false; });
    this.ring.clearAll();
    this.slapQueue.clear();
    this.picks.clear();
    this.phase = PHASES.LOBBY;
    this.dodgerId = null;
    this.lastRound = null;
    this._log('lobby', 'Back to the lobby for a rematch');
  }

  /* ------------------------------------------------------------------ *
   *  State for clients                                                  *
   * ------------------------------------------------------------------ */

  /** Plain object safe to send over Socket.IO. Never includes other players' picks mid-round. */
  getState() {
    return {
      code: this.code,
      phase: this.phase,
      hostId: this.hostId,
      matchNumber: this.matchNumber,
      roundNumber: this.roundNumber,
      // ms left on the pick timer, so every device can show the same countdown
      pickMsLeft: this.phase === PHASES.COUNTING
        ? Math.min(this.pickTimeoutMs, this.msUntilPickTimeout())
        : null,
      picksOpenInMs: this.phase === PHASES.COUNTING
        ? Math.max(0, this.picksOpenAt - this.now())
        : null,
      players: this.roster.toArray().map((p) => {
        const node = this.ring.findByPlayer(p.id);
        return {
          id: p.id, name: p.name, avatar: p.avatar, ready: p.ready, points: p.points,
          active: p.active, connected: p.connected, left: p.left,
          word: node ? node.word : null,
          hasPicked: this.phase === PHASES.COUNTING ? this.picks.has(p.id) : false,
        };
      }),
      ring: this.ring.toArray(),
      lastRound: this.lastRound,
      dodgerId: this.dodgerId,
      slapQueue: this.slapQueue.toArray().map((p) => p.id),
      slapTurn: this.slapTurn
        ? { slapperId: this.slapTurn.slapperId, startedAt: this.slapTurn.startedAt }
        : null, // windowMs stays secret so nobody can time it
      slapResults: this.slapResults,
      scoreboard: this.getScoreboard(),
      log: this.log.recent(10),
    };
  }

  /* ------------------------------------------------------------------ *
   *  Helpers                                                            *
   * ------------------------------------------------------------------ */

  _log(type, text, data = {}) {
    this.log.push({ type, text, at: this.now(), ...data });
  }

  _requirePhase(phase, message) {
    if (this.phase !== phase) throw new GameError('WRONG_PHASE', message);
  }

  _requirePlayer(id) {
    const p = this.getPlayer(id);
    if (!p) throw new GameError('NO_PLAYER', 'Player not in this room');
    return p;
  }

  _requireTurn() {
    this._requirePhase(PHASES.SLAP, 'Not in the slap phase');
    if (!this.slapTurn) throw new GameError('NO_TURN', 'No slap turn is open');
    return this.slapTurn;
  }
}

module.exports = { Room, GameError };
