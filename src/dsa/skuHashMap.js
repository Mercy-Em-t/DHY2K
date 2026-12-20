export class SkuHashMap {
  constructor(products = []) {
    this._byId = new Map();
    this._bySku = new Map();
    for (const product of products) {
      this.set(product);
    }
  }

  set(product) {
    if (!product || !product.id) return this;
    this._byId.set(product.id, product);
    if (product.sku) {
      this._bySku.set(product.sku, product);
    }
    return this;
  }

  get(key) {
    if (key == null) return null;
    return this._byId.get(key) || this._bySku.get(key) || null;
  }

  has(key) {
    return this.get(key) !== null;
  }

  delete(key) {
    const product = this.get(key);
    if (!product) return false;
    this._byId.delete(product.id);
    if (product.sku) this._bySku.delete(product.sku);
    return true;
  }

  get size() {
    return this._byId.size;
  }

  values() {
    return [...this._byId.values()];
  }
}
