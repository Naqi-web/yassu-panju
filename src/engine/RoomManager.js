/**
 * RoomManager: all live rooms on the server.
 * ------------------------------------------
 * Two hash maps (JS Map) give average O(1) lookup:
 *
 *   rooms:   roomCode  -> Room
 *   sockets: socketId  -> { code, playerId }
 *
 * When a socket sends "pick 3", the server does sockets.get(socket.id) to
 * find the room in O(1) instead of scanning every room.
 *
 * Room codes are 6 random characters. On the rare collision we just
 * generate again (expected tries ~1 because the code space is 31^6 ≈ 887M).
 */

const crypto = require('crypto');
const C = require('./constants');
const { Room, GameError } = require('./Room');

class RoomManager {
  constructor(opts = {}) {
    this.random = opts.random || Math.random;
    this.now = opts.now || Date.now;
    this.roomOptions = opts.roomOptions || {}; // passed to every new Room (timers)
    this.rooms = new Map();
    this.sockets = new Map();
  }

  /** Random code from a readable alphabet. O(code length). */
  generateCode() {
    const alphabet = C.ROOM_CODE_ALPHABET;
    let code;
    do {
      code = '';
      for (let i = 0; i < C.ROOM_CODE_LENGTH; i++) {
        code += alphabet[Math.floor(this.random() * alphabet.length)];
      }
    } while (this.rooms.has(code)); // hash lookup, O(1)
    return code;
  }

  /** Normalise user input: trim and uppercase so "abc123 " finds "ABC123". */
  static normaliseCode(code) {
    return String(code || '').trim().toUpperCase();
  }

  /** Hash map search for a room. O(1) average. */
  findRoom(code) {
    return this.rooms.get(RoomManager.normaliseCode(code)) || null;
  }

  createRoom(socketId, name, avatar) {
    if (this.sockets.has(socketId)) throw new GameError('ALREADY_IN_ROOM', 'Leave your current room first');
    const code = this.generateCode();
    const room = new Room(code, { random: this.random, now: this.now, ...this.roomOptions });
    const player = room.addPlayer(socketId, name, avatar); // first player becomes host
    player.token = RoomManager.newToken();
    this.rooms.set(code, room);
    this.sockets.set(socketId, { code, playerId: socketId });
    return room;
  }

  joinRoom(code, socketId, name, avatar) {
    if (this.sockets.has(socketId)) throw new GameError('ALREADY_IN_ROOM', 'Leave your current room first');
    const room = this.findRoom(code);
    if (!room) throw new GameError('NO_ROOM', 'No room with that code');
    const player = room.addPlayer(socketId, name, avatar); // throws on full / duplicate name / wrong phase
    player.token = RoomManager.newToken();
    this.sockets.set(socketId, { code: room.code, playerId: socketId });
    return room;
  }

  /** The room a socket is in, or null. O(1). */
  getRoomBySocket(socketId) {
    const entry = this.sockets.get(socketId);
    return entry ? this.rooms.get(entry.code) || null : null;
  }

  /**
   * Secret handed to the player's browser so it can prove who it is after a
   * refresh. Never included in getState(), so other players can't see it.
   */
  static newToken() {
    return crypto.randomBytes(16).toString('hex');
  }

  /** { code, playerId } for a socket, or null. O(1). */
  getEntry(socketId) {
    return this.sockets.get(socketId) || null;
  }

  /** Player pressed "Leave": removed at once. Empty rooms are deleted. Returns the room or null. */
  leave(socketId) {
    const entry = this.sockets.get(socketId);
    if (!entry) return null;
    this.sockets.delete(socketId);
    return this.removePlayer(entry.code, entry.playerId);
  }

  /**
   * Socket dropped (tab closed, phone locked, refresh). The player keeps
   * their seat for now and is marked "reconnecting".
   * Returns { room, playerId } or null.
   */
  disconnect(socketId) {
    const entry = this.sockets.get(socketId);
    if (!entry) return null;
    this.sockets.delete(socketId);
    const room = this.rooms.get(entry.code);
    if (!room) return null;
    room.setConnected(entry.playerId, false);
    return { room, playerId: entry.playerId };
  }

  /**
   * A browser comes back with its saved playerId + token.
   * Hash lookups for the room, linear search (n <= 5) for the player.
   */
  rejoin(code, playerId, token, socketId) {
    if (this.sockets.has(socketId)) throw new GameError('ALREADY_IN_ROOM', 'Leave your current room first');
    const room = this.findRoom(code);
    const player = room && room.getPlayer(playerId);
    if (!player || player.left || !token || player.token !== token) {
      throw new GameError('CANT_REJOIN', 'Your seat in that room is gone. Join again with the code.');
    }
    // If an old tab is still connected as this player, unlink it. O(S) over sockets, rare.
    for (const [sid, entry] of this.sockets) {
      if (entry.code === room.code && entry.playerId === playerId) this.sockets.delete(sid);
    }
    this.sockets.set(socketId, { code: room.code, playerId });
    room.setConnected(playerId, true);
    return room;
  }

  /** Remove a player for good; deletes the room if nobody is left. Returns the room or null. */
  removePlayer(code, playerId) {
    const room = this.rooms.get(code);
    if (!room) return null;
    room.removePlayer(playerId);
    if (room.isAbandoned()) {
      this.rooms.delete(room.code);
      return null;
    }
    return room;
  }

  /** Called when the reconnect grace period ends: remove the player if still away. */
  dropIfStillAway(code, playerId) {
    const room = this.rooms.get(code);
    const player = room && room.getPlayer(playerId);
    if (!player || player.connected || player.left) return room || null;
    return this.removePlayer(code, playerId);
  }

  get roomCount() {
    return this.rooms.size;
  }
}

module.exports = { RoomManager };
