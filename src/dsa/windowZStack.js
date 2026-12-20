export class WindowZStack {
  constructor(initialWindowIds = [], baseZ = 100) {
    this._baseZ = baseZ;
    this._order = [...initialWindowIds];
  }

  focus(windowId) {
    if (!windowId) return this;
    const idx = this._order.indexOf(windowId);
    if (idx !== -1) {
      this._order.splice(idx, 1);
    }
    this._order.push(windowId);
    return this;
  }

  remove(windowId) {
    const idx = this._order.indexOf(windowId);
    if (idx !== -1) {
      this._order.splice(idx, 1);
    }
    return this;
  }

  getActiveWindowId() {
    return this._order.length ? this._order[this._order.length - 1] : null;
  }

  getZIndexMap() {
    const map = {};
    for (let i = 0; i < this._order.length; i++) {
      map[this._order[i]] = this._baseZ + i;
    }
    return map;
  }

  getTaskbarAriaMap() {
    const active = this.getActiveWindowId();
    const map = {};
    for (const id of this._order) {
      map[id] = id === active ? 'true' : 'false';
    }
    return map;
  }
}
