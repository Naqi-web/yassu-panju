/**
 * CircularLinkedList
 * ------------------
 * Holds the 5 chant words of the game in a ring:
 *
 *   Yassu -> Panju -> Har -> Kabootar -> Dolli -> (back to Yassu)
 *
 * Each node stores a chant word and the player who owns that word
 * (or null if nobody owns it, e.g. fewer than 5 players, or that
 * player has been eliminated).
 *
 * Why a circular list? Counting "one word per finger" wraps from Dolli
 * back to Yassu forever. Following `next` pointers models that wrap
 * naturally, with no index arithmetic or bounds checks.
 *
 * Complexity:
 *   - build (append n words): O(n)
 *   - walk(steps):            O(steps)  (we use steps mod size, so O(size))
 *   - findByWord / findByPlayer: O(size), size <= 5
 *   - assign / clear on a found node: O(1)
 */

class ChantNode {
  constructor(word) {
    this.word = word;     // the chant word, e.g. "Yassu"
    this.player = null;   // player object holding this word, or null
    this.next = null;     // pointer to the next node in the ring
  }
}

class CircularLinkedList {
  constructor() {
    this.head = null; // first node ("Yassu")
    this.tail = null; // last node ("Dolli"); tail.next === head
    this.size = 0;
  }

  /** Append a word at the end of the ring. O(1) thanks to the tail pointer. */
  append(word) {
    const node = new ChantNode(word);
    if (this.head === null) {
      this.head = node;
      this.tail = node;
      node.next = node; // a ring of one points to itself
    } else {
      this.tail.next = node;
      node.next = this.head;
      this.tail = node;
    }
    this.size++;
    return node;
  }

  /**
   * Walk `steps` nodes forward starting from head.
   * walk(0) returns head (Yassu), walk(4) returns Dolli, walk(5) is Yassu again.
   * We reduce steps with mod first so the walk never exceeds one lap: O(size).
   */
  walk(steps) {
    if (this.size === 0) return null;
    let node = this.head;
    const effective = ((steps % this.size) + this.size) % this.size;
    for (let i = 0; i < effective; i++) node = node.next;
    return node;
  }

  /** Linear search for a node by its word. O(size). */
  findByWord(word) {
    return this._find((n) => n.word === word);
  }

  /** Linear search for the node a player currently holds. O(size). */
  findByPlayer(playerId) {
    return this._find((n) => n.player !== null && n.player.id === playerId);
  }

  /** Give a word to a player. O(size) for the search, O(1) for the update. */
  assign(word, player) {
    const node = this.findByWord(word);
    if (!node) throw new Error(`Unknown chant word: ${word}`);
    node.player = player;
    return node;
  }

  /** Remove every player from the ring (used when a new match starts). O(size). */
  clearAll() {
    this.forEach((n) => { n.player = null; });
  }

  /**
   * "Eliminate" a player: their node stays in the ring (the word is still
   * chanted) but now holds null. O(size) search + O(1) update.
   */
  clearPlayer(playerId) {
    const node = this.findByPlayer(playerId);
    if (node) node.player = null;
    return node;
  }

  /** Players still holding a word, in ring order. O(size). */
  activePlayers() {
    const out = [];
    this.forEach((n) => { if (n.player) out.push(n.player); });
    return out;
  }

  /** Visit every node exactly once, starting at head. O(size). */
  forEach(fn) {
    if (this.head === null) return;
    let node = this.head;
    let i = 0;
    do {
      fn(node, i++);
      node = node.next;
    } while (node !== this.head);
  }

  /** Plain array snapshot, handy for sending to clients and for tests. */
  toArray() {
    const out = [];
    this.forEach((n) => out.push({ word: n.word, playerId: n.player ? n.player.id : null }));
    return out;
  }

  _find(predicate) {
    let found = null;
    this.forEach((n) => { if (!found && predicate(n)) found = n; });
    return found;
  }
}

module.exports = { CircularLinkedList, ChantNode };
