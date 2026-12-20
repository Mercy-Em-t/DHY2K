export class PriorityQueue {
  constructor() {
    this._heap = [];
    this._seq = 0;
  }

  get size() {
    return this._heap.length;
  }

  _compare(a, b) {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return a.seq - b.seq; // FIFO stability for equal priority tiers
  }

  _swap(i, j) {
    const tmp = this._heap[i];
    this._heap[i] = this._heap[j];
    this._heap[j] = tmp;
  }

  push(item, priority = 2) {
    this._seq += 1;
    this._heap.push({ item, priority, seq: this._seq });
    this._siftUp(this._heap.length - 1);
    return this;
  }

  peek() {
    return this._heap.length ? this._heap[0].item : null;
  }

  pop() {
    if (!this._heap.length) return null;
    const min = this._heap[0].item;
    const last = this._heap.pop();
    if (this._heap.length > 0) {
      this._heap[0] = last;
      this._siftDown(0);
    }
    return min;
  }

  _siftUp(idx) {
    let cur = idx;
    while (cur > 0) {
      const parent = Math.floor((cur - 1) / 2);
      if (this._compare(this._heap[cur], this._heap[parent]) < 0) {
        this._swap(cur, parent);
        cur = parent;
      } else {
        break;
      }
    }
  }

  _siftDown(idx) {
    let cur = idx;
    const n = this._heap.length;
    while (true) {
      const left = 2 * cur + 1;
      const right = 2 * cur + 2;
      let smallest = cur;
      if (left < n && this._compare(this._heap[left], this._heap[smallest]) < 0) {
        smallest = left;
      }
      if (right < n && this._compare(this._heap[right], this._heap[smallest]) < 0) {
        smallest = right;
      }
      if (smallest !== cur) {
        this._swap(cur, smallest);
        cur = smallest;
      } else {
        break;
      }
    }
  }
}
