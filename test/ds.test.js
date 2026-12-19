const test = require('node:test');
const assert = require('node:assert/strict');
const { CircularLinkedList } = require('../src/ds/CircularLinkedList');
const { Queue } = require('../src/ds/Queue');
const { Stack } = require('../src/ds/Stack');
const { DynamicArray, mergeSort } = require('../src/ds/DynamicArray');

test('CircularLinkedList: wraps from tail back to head', () => {
  const ring = new CircularLinkedList();
  ['A', 'B', 'C'].forEach((w) => ring.append(w));
  assert.equal(ring.size, 3);
  assert.equal(ring.tail.next, ring.head);
  assert.equal(ring.walk(0).word, 'A');
  assert.equal(ring.walk(2).word, 'C');
  assert.equal(ring.walk(3).word, 'A');
  assert.equal(ring.walk(7).word, 'B');
});

test('CircularLinkedList: assign, find and clear players', () => {
  const ring = new CircularLinkedList();
  ['A', 'B', 'C'].forEach((w) => ring.append(w));
  ring.assign('A', { id: 'p1' });
  ring.assign('C', { id: 'p3' });
  assert.equal(ring.findByPlayer('p3').word, 'C');
  assert.deepEqual(ring.activePlayers().map((p) => p.id), ['p1', 'p3']);
  ring.clearPlayer('p1');
  assert.equal(ring.findByWord('A').player, null);
  assert.equal(ring.size, 3, 'clearing a player keeps the node');
  assert.throws(() => ring.assign('Z', {}));
});

test('Queue: FIFO order and O(1) ends', () => {
  const q = new Queue();
  assert.equal(q.dequeue(), undefined);
  q.enqueue(1); q.enqueue(2); q.enqueue(3);
  assert.equal(q.peek(), 1);
  assert.equal(q.dequeue(), 1);
  assert.equal(q.dequeue(), 2);
  q.enqueue(4);
  assert.deepEqual(q.toArray(), [3, 4]);
  assert.equal(q.length, 2);
});

test('Queue: remove from middle and tail keeps pointers right', () => {
  const q = new Queue();
  [1, 2, 3].forEach((v) => q.enqueue(v));
  assert.equal(q.remove((v) => v === 3), 3);
  q.enqueue(9);
  assert.deepEqual(q.toArray(), [1, 2, 9]);
  q.remove((v) => v === 1);
  assert.equal(q.peek(), 2);
  assert.equal(q.remove((v) => v === 42), undefined);
});

test('Stack: LIFO, recent() newest first, limit drops oldest', () => {
  const s = new Stack(3);
  [1, 2, 3, 4].forEach((v) => s.push(v));
  assert.equal(s.size, 3);
  assert.equal(s.peek(), 4);
  assert.deepEqual(s.recent(2), [4, 3]);
  assert.equal(s.pop(), 4);
  assert.deepEqual(s.recent(10), [3, 2]);
});

test('DynamicArray: grows by doubling and keeps order', () => {
  const a = new DynamicArray(2);
  for (let i = 0; i < 5; i++) a.push(i);
  assert.equal(a.length, 5);
  assert.equal(a.capacity, 8);
  assert.equal(a.get(4), 4);
  assert.equal(a.removeAt(1), 1);
  assert.deepEqual(a.toArray(), [0, 2, 3, 4]);
  assert.equal(a.findIndex((v) => v === 3), 2);
  assert.throws(() => a.get(10), RangeError);
});

test('mergeSort: sorts and is stable', () => {
  const items = [{ k: 2, n: 'a' }, { k: 1, n: 'b' }, { k: 2, n: 'c' }, { k: 0, n: 'd' }];
  const out = mergeSort(items, (x, y) => x.k - y.k).map((x) => x.n);
  assert.deepEqual(out, ['d', 'b', 'a', 'c']);
});
