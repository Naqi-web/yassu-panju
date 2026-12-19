/**
 * GameServer: connects Socket.IO to the Phase 1 engine.
 * ----------------------------------------------------
 * The engine (Room / RoomManager) holds all rules and data structures and
 * never uses real timers. This file adds the "real world" parts:
 *
 *   - socket events in  -> engine method calls
 *   - engine state out  -> broadcast to everyone in the room
 *   - real timers       -> pick timeout, slap windows, pauses for animations
 *   - disconnect cleanup
 *
 * The server is the single source of truth: clients only send intentions
 * ("I pick 3", "I slap") and draw whatever state the server sends back.
 *
 * Events, client -> server (each one takes an ack callback that gets
 * { ok: true, ... } or { ok: false, error: { code, message } }):
 *   room:create  { name, avatar }        -> { code, playerId, token }
 *   room:join    { code, name, avatar }  -> { code, playerId, token }
 *   room:rejoin  { code, playerId, token } after a refresh -> { code, playerId }
 *   room:leave
 *   player:ready { ready }
 *   game:start
 *   round:pick   { fingers }
 *   slap:hit
 *   slap:pull    { reactionMs } timed on the Dodger's device from swing start
 *   slap:landed  the Dodger's device saw the hand land before any pull
 *   game:rematch
 *
 * Events, server -> clients in the room:
 *   room:state    full public state (Room.getState())
 *   round:result  one counting round, for the chant animation
 *   slap:turn     { slapperId, dodgerId, maxMs, durationMs } a slap turn opened (preload the swing)
 *   slap:swing    { slapperId, durationMs } the slapper swung; the hand lands in durationMs
 *   slap:result   who won the turn
 *   match:over    { scoreboard }
 */

const { RoomManager } = require('../src/engine/RoomManager');
const C = require('../src/engine/constants');

const { PHASES } = C;

const DEFAULTS = {
  pickTimeoutMs: C.PICK_TIMEOUT_MS, // 10 s to pick
  revealDelayMs: 4500,   // pause after each round so the chant animation can play (~4 s)
  slapTurnMaxMs: 20000,   // slapper must slap within this or the Dodger gets the point
  turnGapMs: 2500,       // pause between slap turns (and before the first one)
  graceMs: 30,           // small extra wait after the window before judging
  reportWaitMs: 2500,    // after the window, how long to wait for the Dodger's device to report
  reconnectGraceMs: 20000, // a dropped player keeps their seat this long (refresh, phone locked)
};

class GameServer {
  /**
   * @param {import('socket.io').Server} io
   * @param {object} [options] timing overrides (tests use short ones)
   */
  constructor(io, options = {}) {
    this.io = io;
    this.opts = { ...DEFAULTS, ...options };
    this.rooms = new RoomManager({
      roomOptions: { pickTimeoutMs: this.opts.pickTimeoutMs, pickDelayMs: this.opts.revealDelayMs },
    });
    // roomCode -> { pick, pickRound, slap, next, overSent }. A Map again: O(1) per room.
    this.timers = new Map();
    // playerId -> reconnect grace timer
    this.awayTimers = new Map();

    io.on('connection', (socket) => this._onConnection(socket));
  }

  /* ---------------- wiring ---------------- */

  _onConnection(socket) {
    // Measure this device's round-trip time every 2 s (smoothed), used to
    // make the dodge fair over Wi-Fi. See Room.pull().
    socket.data.rtt = 0;
    const ping = setInterval(() => {
      const sent = Date.now();
      socket.timeout(1500).emit('yp:ping', (err) => {
        if (err) return;
        const rtt = Date.now() - sent;
        socket.data.rtt = socket.data.rtt ? Math.round(socket.data.rtt * 0.7 + rtt * 0.3) : rtt;
      });
    }, 2000);
    socket.on('disconnect', () => clearInterval(ping));

    const on = (event, handler) => {
      socket.on(event, (payload, ack) => {
        if (typeof payload === 'function') { ack = payload; payload = {}; }
        const reply = typeof ack === 'function' ? ack : () => {};
        try {
          reply({ ok: true, ...(handler(payload || {}) || {}) });
        } catch (err) {
          if (!err.code) console.error(err); // a real bug, not a game rule
          reply({ ok: false, error: { code: err.code || 'SERVER_ERROR', message: err.message } });
        }
      });
    };

    on('room:create', ({ name, avatar }) => {
      const room = this.rooms.createRoom(socket.id, name, avatar);
      socket.join(room.code);
      this._broadcast(room);
      return { code: room.code, playerId: socket.id, token: room.getPlayer(socket.id).token };
    });

    on('room:join', ({ code, name, avatar }) => {
      const room = this.rooms.joinRoom(code, socket.id, name, avatar);
      socket.join(room.code);
      this._broadcast(room);
      return { code: room.code, playerId: socket.id, token: room.getPlayer(socket.id).token };
    });

    // After a refresh or a dropped connection the browser sends its saved seat.
    on('room:rejoin', ({ code, playerId, token }) => {
      const room = this.rooms.rejoin(code, playerId, token, socket.id);
      clearTimeout(this.awayTimers.get(playerId));
      this.awayTimers.delete(playerId);
      socket.join(room.code);
      this._broadcast(room);
      return { code: room.code, playerId };
    });

    on('room:leave', () => { this._leave(socket); });

    on('player:ready', ({ ready = true }) => {
      const { room, playerId } = this._ctx(socket);
      room.setReady(playerId, ready);
      this._broadcast(room);
    });

    on('game:start', () => {
      const { room, playerId } = this._ctx(socket);
      room.start(playerId);
      this._timersFor(room.code).overSent = false;
      this._broadcast(room);
      this._drive(room);
    });

    on('round:pick', ({ fingers }) => {
      const { room, playerId } = this._ctx(socket);
      room.submitPick(playerId, fingers);
      this._broadcast(room); // shows "has picked" ticks, never the number
      this._drive(room);     // resolves at once if everyone has picked
    });

    on('slap:hit', () => {
      const { room, playerId } = this._ctx(socket);
      const turn = room.slap(playerId);
      // durationMs lets every screen animate the hand coming down so it lands
      // exactly when the dodge window closes: "pull before it lands".
      this.io.to(room.code).emit('slap:swing', { slapperId: playerId, durationMs: turn.windowMs });
      const t = this._timersFor(room.code);
      clearTimeout(t.slap);
      if (turn.pullAt !== null) {
        this._resolveSlap(room); // dodger already flinched
      } else {
        // Wait out the secret window, then judge. A pull before that resolves early.
        // The Dodger's device reports a pull or a landing. This timer is only a
        // fallback if that report never comes (e.g. the Dodger's phone dropped).
        t.slap = setTimeout(() => this._resolveSlap(room), turn.windowMs + this.opts.reportWaitMs + this.opts.graceMs);
      }
    });

    on('slap:pull', ({ reactionMs } = {}) => {
      const { room, playerId } = this._ctx(socket);
      if (typeof reactionMs === 'number') room.pullWithReaction(playerId, reactionMs);
      else room.pull(playerId, Date.now(), socket.data.rtt); // older clients: server timing
      // Pull before the slap = flinch, pull after = dodge or too slow.
      // Either way the result is known now.
      this._resolveSlap(room);
    });

    on('slap:landed', () => {
      const { room, playerId } = this._ctx(socket);
      // Only the Dodger's own screen decides "it landed", and only after a slap.
      if (room.dodgerId === playerId && room.slapTurn && room.slapTurn.slapAt !== null && room.slapTurn.pullAt === null) {
        this._resolveSlap(room); // no pull -> HIT
      }
    });

    on('game:rematch', () => {
      const { room, playerId } = this._ctx(socket);
      room.newMatch(playerId);
      this._broadcast(room);
      this._drive(room);
    });

    socket.on('disconnect', () => this._away(socket));
  }

  /* ---------------- game flow ---------------- */

  /**
   * Look at the room's phase and make sure the right timer is running.
   * Called after anything that could change the phase.
   */
  _drive(room) {
    const t = this._timersFor(room.code);

    switch (room.phase) {
      case PHASES.COUNTING:
        if (room.allPicked()) {
          this._resolveRound(room);
        } else if (t.pickRound !== room.roundNumber) {
          // New round: start its timeout (includes the animation pause).
          clearTimeout(t.pick);
          t.pickRound = room.roundNumber;
          const round = room.roundNumber;
          t.pick = setTimeout(() => {
            if (room.phase === PHASES.COUNTING && room.roundNumber === round) this._resolveRound(room);
          }, room.msUntilPickTimeout());
        }
        break;

      case PHASES.SLAP:
        clearTimeout(t.pick);
        if (!room.slapTurn) {
          clearTimeout(t.slap); // e.g. the slapper left mid-turn
          if (!t.next) {
            // First turn waits for the last chant animation too.
            const wait = room.slapResults.length === 0 ? this.opts.revealDelayMs : this.opts.turnGapMs;
            t.next = setTimeout(() => { t.next = null; this._startSlapTurn(room); }, wait);
          }
        }
        break;

      case PHASES.FINISHED:
        this._clearTimers(room.code, { keepEntry: true });
        if (!t.overSent) {
          t.overSent = true;
          this.io.to(room.code).emit('match:over', { scoreboard: room.getScoreboard() });
        }
        break;

      default: // LOBBY
        this._clearTimers(room.code, { keepEntry: true });
        t.overSent = false;
    }
  }

  _resolveRound(room) {
    const t = this._timersFor(room.code);
    clearTimeout(t.pick);
    t.pickRound = null;
    const summary = room.resolveRound();
    this.io.to(room.code).emit('round:result', summary);
    this._broadcast(room);
    this._drive(room); // next round timer, or the slap phase
  }

  _startSlapTurn(room) {
    if (!this._alive(room) || room.phase !== PHASES.SLAP || room.slapTurn) return;
    const turn = room.nextSlapTurn(); // dequeues the next slapper
    if (turn) {
      this.io.to(room.code).emit('slap:turn', {
        slapperId: turn.slapperId, dodgerId: room.dodgerId, maxMs: this.opts.slapTurnMaxMs,
        durationMs: turn.windowMs, // so every device can preload the swing animation
      });
      const t = this._timersFor(room.code);
      t.slap = setTimeout(() => this._resolveSlap(room), this.opts.slapTurnMaxMs);
    }
    this._broadcast(room);
    this._drive(room);
  }

  _resolveSlap(room) {
    if (!this._alive(room) || room.phase !== PHASES.SLAP || !room.slapTurn) return;
    clearTimeout(this._timersFor(room.code).slap);
    const result = room.resolveSlapTurn();
    this.io.to(room.code).emit('slap:result', result);
    this._broadcast(room);
    this._drive(room); // next turn, or match over
  }

  /* ---------------- leaving ---------------- */

  /** "Leave room" pressed: remove the player straight away. */
  _leave(socket) {
    const entry = this.rooms.getEntry(socket.id);
    if (!entry) return;
    socket.leave(entry.code);
    const room = this.rooms.leave(socket.id); // null if the room is now empty
    this._afterRemoval(entry.code, room);
  }

  /** Connection dropped: keep the seat for reconnectGraceMs, then remove. */
  _away(socket) {
    const info = this.rooms.disconnect(socket.id);
    if (!info) return;
    const { room, playerId } = info;
    this._broadcast(room); // shows "reconnecting..."
    clearTimeout(this.awayTimers.get(playerId));
    this.awayTimers.set(playerId, setTimeout(() => {
      this.awayTimers.delete(playerId);
      const after = this.rooms.dropIfStillAway(room.code, playerId);
      this._afterRemoval(room.code, after);
    }, this.opts.reconnectGraceMs));
  }

  _afterRemoval(code, room) {
    if (!room) {
      this._clearTimers(code);
      return;
    }
    this._broadcast(room);
    this._drive(room);
  }

  /* ---------------- helpers ---------------- */

  /** The room and player behind a socket. O(1) hash lookups. */
  _ctx(socket) {
    const entry = this.rooms.getEntry(socket.id);
    const room = entry && this.rooms.findRoom(entry.code);
    if (!room) {
      const err = new Error('You are not in a room');
      err.code = 'NOT_IN_ROOM';
      throw err;
    }
    return { room, playerId: entry.playerId };
  }

  _alive(room) {
    return this.rooms.findRoom(room.code) === room;
  }

  _broadcast(room) {
    this.io.to(room.code).emit('room:state', room.getState());
  }

  _timersFor(code) {
    if (!this.timers.has(code)) this.timers.set(code, { pick: null, pickRound: null, slap: null, next: null, overSent: false });
    return this.timers.get(code);
  }

  _clearTimers(code, { keepEntry = false } = {}) {
    const t = this.timers.get(code);
    if (!t) return;
    clearTimeout(t.pick); clearTimeout(t.slap); clearTimeout(t.next);
    t.pick = t.slap = t.next = null;
    t.pickRound = null;
    if (!keepEntry) this.timers.delete(code);
  }

  /** Stop every timer (used when the server shuts down, and in tests). */
  close() {
    for (const code of [...this.timers.keys()]) this._clearTimers(code);
    for (const t of this.awayTimers.values()) clearTimeout(t);
    this.awayTimers.clear();
  }
}

module.exports = { GameServer, DEFAULTS };
