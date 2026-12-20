class LRUNode {
  constructor(key, value) {
    this.key = key;
    this.value = value;
    this.prev = null;
    this.next = null;
  }
}

export class LRUCache {
  constructor(capacity = 15) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError('LRUCache capacity must be a positive integer');
    }
    this.capacity = capacity;
    this._map = new Map();
    // Sentinel head (MRU side) and tail (LRU side)
    this._head = new LRUNode(null, null);
    this._tail = new LRUNode(null, null);
    this._head.next = this._tail;
    this._tail.prev = this._head;
  }

  _removeNode(node) {
    node.prev.next = node.next;
    node.next.prev = node.prev;
    node.prev = null;
    node.next = null;
  }

  _insertAtHead(node) {
    node.next = this._head.next;
    node.prev = this._head;
    this._head.next.prev = node;
    this._head.next = node;
  }

  get(key) {
    const node = this._map.get(key);
    if (!node) return undefined;
    this._removeNode(node);
    this._insertAtHead(node);
    return node.value;
  }

  set(key, value) {
    const existing = this._map.get(key);
    if (existing) {
      existing.value = value;
      this._removeNode(existing);
      this._insertAtHead(existing);
      return this;
    }

    const node = new LRUNode(key, value);
    this._map.set(key, node);
    this._insertAtHead(node);

    if (this._map.size > this.capacity) {
      const lru = this._tail.prev;
      this._removeNode(lru);
      this._map.delete(lru.key);
    }
    return this;
  }

  has(key) {
    return this._map.has(key);
  }

  get size() {
    return this._map.size;
  }

  toArray() {
    const keys = [];
    let cur = this._head.next;
    while (cur && cur !== this._tail) {
      keys.push(cur.key);
      cur = cur.next;
    }
    return keys;
  }
}
