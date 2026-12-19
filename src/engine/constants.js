/** Game-wide constants. Kept in one place so the report and code agree. */
module.exports = Object.freeze({
  // Chant words in seat order. Player 1 is Yassu, player 2 is Panju, ...
  CHANT_WORDS: Object.freeze(['Yassu', 'Panju', 'Har', 'Kabootar', 'Dolli']),
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 5,
  MIN_FINGERS: 1,
  MAX_FINGERS: 5,
  PICK_TIMEOUT_MS: 10000,     // a player who has not picked in 10 s gets a random pick
  SLAP_WINDOW_MIN_MS: 400,    // dodge reaction window is random in [400, 600] ms
  SLAP_WINDOW_MAX_MS: 600,
  // A pull is judged up to this much earlier to make up for Wi-Fi delay
  // (the Dodger sees the swing late and their pull arrives late).
  MAX_LATENCY_COMP_MS: 150,
  POINTS_PER_WIN: 100,        // +100 for a successful slap or a successful dodge
  ROOM_CODE_LENGTH: 6,
  // No 0/O or 1/I/L so codes are easy to read out loud to friends
  ROOM_CODE_ALPHABET: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789',
  MAX_NAME_LENGTH: 16,
  // Player logos the lobby lets you choose from (Phase 3 draws the pictures)
  AVATARS: Object.freeze(['jalebi', 'samosa', 'lassi', 'ladoo', 'chai', 'paratha', 'golgappa', 'kulfi']),
  LOG_LIMIT: 50,
  PHASES: Object.freeze({
    LOBBY: 'LOBBY',
    COUNTING: 'COUNTING',
    SLAP: 'SLAP',
    FINISHED: 'FINISHED',
  }),
});
