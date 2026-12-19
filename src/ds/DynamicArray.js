/**
 * DynamicArray
 * ------------
 * A resizable array implemented by hand on top of a fixed-capacity
 * storage block, to show how growth works:
 *   when full, allocate a new block of DOUBLE the capacity and copy.
 *
 * Used for: the room roster (players in seat order) and the scoreboard
 * (players sorted by points).
 *
 * Complexity:
 *   get/set by index  O(1)
 *   push              O(1) amortized (an occasional O(n) resize)
 *   removeAt          O(n) (shift elements left)
 *   find / indexOf    O(n) linear search (n <= 5 here)
 *   sort (merge sort) O(n log n), stable
 */

class DynamicArray {
  constructor(initialCapacity = 4) {
    this.capacity = Math.max(1, initialCapacity);
    this.data = new Array(this.capacity);
    this.length = 0;
  }

  _grow() {
    const bigger = new Array(this.capacity * 2);
    for (let i = 0; i < this.length; i++) bigger[i] = this.data[i];
    this.data = bigger;
    this.capacity *= 2;
  }

  _check(index) {
    if (index < 0 || index >= this.length) throw new RangeError(`Index ${index} out of range`);
  }

  push(value) {
    if (this.length === this.capacity) this._grow();
    this.data[this.length++] = value;
    return this.length;
  }

  get(index) {
    this._check(index);
    return this.data[index];
  }

  set(index, value) {
    this._check(index);
    this.data[index] = value;
  }

  removeAt(index) {
    this._check(index);
    const removed = this.data[index];
    for (let i = index; i < this.length - 1; i++) this.data[i] = this.data[i + 1];
    this.data[--this.length] = undefined;
    return removed;
  }

  /** Linear search: index of first element matching predicate, or -1. */
  findIndex(predicate) {
    for (let i = 0; i < this.length; i++) if (predicate(this.data[i], i)) return i;
    return -1;
  }

  find(predicate) {
    const i = this.findIndex(predicate);
    return i === -1 ? undefined : this.data[i];
  }

  forEach(fn) {
    for (let i = 0; i < this.length; i++) fn(this.data[i], i);
  }

  toArray() {
    const out = [];
    for (let i = 0; i < this.length; i++) out.push(this.data[i]);
    return out;
  }

  /**
   * Returns a NEW DynamicArray sorted with merge sort (stable, O(n log n)).
   * compare(a, b) < 0 means a comes first, like Array.prototype.sort.
   */
  sorted(compare) {
    const result = new DynamicArray(this.capacity);
    for (const v of mergeSort(this.toArray(), compare)) result.push(v);
    return result;
  }
}

/** Classic top-down merge sort. Splits in half, sorts each, merges. */
function mergeSort(arr, compare) {
  if (arr.length <= 1) return arr;
  const mid = Math.floor(arr.length / 2);
  const left = mergeSort(arr.slice(0, mid), compare);
  const right = mergeSort(arr.slice(mid), compare);
  const merged = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    // "<= 0" keeps equal elements in original order (stability)
    if (compare(left[i], right[j]) <= 0) merged.push(left[i++]);
    else merged.push(right[j++]);
  }
  while (i < left.length) merged.push(left[i++]);
  while (j < right.length) merged.push(right[j++]);
  return merged;
}

module.exports = { DynamicArray, mergeSort };
