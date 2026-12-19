/**
 * Queue (FIFO), built on a singly linked list.
 * ---------------------------------------------
 * Used for the slap order: players are enqueued in the order they were
 * eliminated, and dequeued one by one to take their slap turn.
 *
 * Why a linked list and not array.shift()? shift() is O(n) because it
 * moves every element. With head/tail pointers both ends are O(1).
 *
 * Complexity:
 *   enqueue O(1), dequeue O(1), peek O(1), size O(1)
 *   remove(predicate) O(n)  (only used if a player leaves mid-game)
 *   toArray O(n)
 */

class QueueNode {
  constructor(value) {
    this.value = value;
    this.next = null;
  }
}

class Queue {
  constructor() {
    this.head = null; // front: next to be dequeued
    this.tail = null; // back: most recently enqueued
    this.length = 0;
  }

  enqueue(value) {
    const node = new QueueNode(value);
    if (this.tail) this.tail.next = node;
    else this.head = node;
    this.tail = node;
    this.length++;
  }

  dequeue() {
    if (!this.head) return undefined;
    const value = this.head.value;
    this.head = this.head.next;
    if (!this.head) this.tail = null;
    this.length--;
    return value;
  }

  peek() {
    return this.head ? this.head.value : undefined;
  }

  isEmpty() {
    return this.length === 0;
  }

  /** Remove the first value matching predicate. O(n). Returns the value or undefined. */
  remove(predicate) {
    let prev = null;
    let node = this.head;
    while (node) {
      if (predicate(node.value)) {
        if (prev) prev.next = node.next;
        else this.head = node.next;
        if (node === this.tail) this.tail = prev;
        this.length--;
        return node.value;
      }
      prev = node;
      node = node.next;
    }
    return undefined;
  }

  clear() {
    this.head = this.tail = null;
    this.length = 0;
  }

  toArray() {
    const out = [];
    for (let n = this.head; n; n = n.next) out.push(n.value);
    return out;
  }
}

module.exports = { Queue };
