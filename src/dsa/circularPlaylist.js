import { normalizeTrackIndex } from '../utils/sanitize.js';

class PlaylistNode {
  constructor(track, index) {
    this.track = track;
    this.index = index;
    this.prev = this;
    this.next = this;
  }
}

export class CircularPlaylist {
  constructor(tracks = [], initialIndex = 0) {
    this._nodes = [];
    this._byId = new Map();
    this._current = null;

    for (let i = 0; i < tracks.length; i++) {
      const node = new PlaylistNode(tracks[i], i);
      this._nodes.push(node);
      if (tracks[i] && tracks[i].id !== undefined) {
        this._byId.set(tracks[i].id, node);
      }
    }

    const len = this._nodes.length;
    if (len > 0) {
      for (let i = 0; i < len; i++) {
        this._nodes[i].next = this._nodes[(i + 1) % len];
        this._nodes[i].prev = this._nodes[(i - 1 + len) % len];
      }
      this._current = this._nodes[normalizeTrackIndex(initialIndex, len)];
    }
  }

  get length() {
    return this._nodes.length;
  }

  get currentIndex() {
    return this._current ? this._current.index : -1;
  }

  current() {
    return this._current ? this._current.track : null;
  }

  next() {
    if (!this._current) return null;
    this._current = this._current.next;
    return this._current.track;
  }

  prev() {
    if (!this._current) return null;
    this._current = this._current.prev;
    return this._current.track;
  }

  selectByIndex(index) {
    if (!this._nodes.length) return null;
    const safeIdx = normalizeTrackIndex(index, this._nodes.length);
    this._current = this._nodes[safeIdx];
    return this._current.track;
  }

  selectById(id) {
    const node = this._byId.get(id);
    if (!node) return null;
    this._current = node;
    return node.track;
  }
}
