/**
 * Counting algorithm (modular elimination)
 * ----------------------------------------
 * Everyone shows 1..5 fingers. Let F be the total.
 * Starting at Yassu we chant one word per finger, wrapping Dolli -> Yassu.
 * The word on the F-th finger loses.
 *
 * Counting F words starting from the first word means we move F - 1 steps
 * from the head of the ring, so:
 *
 *     losing index = (F - 1) mod 5
 *
 * The ring always has all 5 words, even with fewer players. If the losing
 * word belongs to nobody (null node), nobody is out and everyone picks again.
 *
 * Complexity: summing fingers O(p) for p players, ring walk O(5) = O(1).
 */

const { CHANT_WORDS, MIN_FINGERS, MAX_FINGERS } = require('./constants');
const { CircularLinkedList } = require('../ds/CircularLinkedList');

/** True if n is a whole number from 1 to 5. */
function isValidFingers(n) {
  return Number.isInteger(n) && n >= MIN_FINGERS && n <= MAX_FINGERS;
}

/** (F - 1) mod 5: which chant word (0 = Yassu ... 4 = Dolli) loses. */
function losingWordIndex(total, ringSize = CHANT_WORDS.length) {
  return (total - 1) % ringSize;
}

/**
 * The words chanted, one per finger. Useful for the counting animation
 * on the frontend. e.g. total 7 -> [Yassu, Panju, Har, Kabootar, Dolli, Yassu, Panju]
 * O(F).
 */
function chantSequence(total, words = CHANT_WORDS) {
  const out = [];
  for (let i = 0; i < total; i++) out.push(words[i % words.length]);
  return out;
}

/** A fresh ring of the 5 chant words with nobody assigned. */
function buildChantRing(words = CHANT_WORDS) {
  const ring = new CircularLinkedList();
  for (const w of words) ring.append(w);
  return ring;
}

/**
 * countRound(fingers, ring?)
 *
 * @param {number[] | Map<any, number>} fingers  each player's finger count
 * @param {CircularLinkedList} [ring]  ring with players assigned. If omitted,
 *        only the word is computed (no player lookup).
 * @returns {{ total, steps, word, player, sequence }}
 *        player is the eliminated player, or null if the word is unowned.
 */
function countRound(fingers, ring) {
  const values = fingers instanceof Map ? [...fingers.values()] : fingers;
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error('countRound needs at least one finger value');
  }
  let total = 0;
  for (const v of values) {
    if (!isValidFingers(v)) throw new Error(`Invalid finger count: ${v}`);
    total += v;
  }

  const r = ring || buildChantRing();
  const steps = total - 1;          // F words from head = F - 1 moves
  const node = r.walk(steps);       // walk() applies mod ring size
  return {
    total,
    steps: losingWordIndex(total, r.size),
    word: node.word,
    player: node.player,            // null => nobody is out this round
    sequence: chantSequence(total),
  };
}

module.exports = { countRound, losingWordIndex, chantSequence, buildChantRing, isValidFingers };
