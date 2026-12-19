/**
 * Stack (LIFO)
 * ------------
 * Used as the game's action log. Every event (join, pick, elimination,
 * slap, dodge) is pushed on top, so the most recent event is always
 * peek(). The UI shows the "recent actions" by reading from the top down.
 *
 * Backed by a JS array where the end of the array is the top of the
 * stack: push/pop at the end are O(1) amortized.
 *
 * An optional `limit` caps memory: when full, the oldest (bottom) entry
 * is dropped. That drop is O(n), but n is the small fixed limit.
 *
 * Complexity:
 *   push O(1) amortized, pop O(1), peek O(1), recent(k) O(k)
 */

class Stack {
  constructor(limit = Infinity) {
    this.items = [];
    this.limit = limit;
  }

  push(item) {
    this.items.push(item);
    if (this.items.length > this.limit) this.items.shift(); // drop oldest
    return this.items.length;
  }

  pop() {
    return this.items.pop();
  }

  peek() {
    return this.items[this.items.length - 1];
  }

  isEmpty() {
    return this.items.length === 0;
  }

  get size() {
    return this.items.length;
  }

  /** The k most recent items, newest first. O(k). */
  recent(k = 10) {
    const out = [];
    for (let i = this.items.length - 1; i >= 0 && out.length < k; i--) out.push(this.items[i]);
    return out;
  }

  clear() {
    this.items = [];
  }
}

module.exports = { Stack };
