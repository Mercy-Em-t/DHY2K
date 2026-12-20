export class CategoryTree {
  constructor(root = { slug: 'root', name: 'Root' }) {
    this._root = { ...root, parent: null, children: [] };
    this._index = new Map([[root.slug, this._root]]);
  }

  addCategory(parentSlug, category) {
    const parent = this._index.get(parentSlug);
    if (!parent || !category || !category.slug) return false;
    const node = { ...category, parent: parentSlug, children: [] };
    parent.children.push(node);
    this._index.set(category.slug, node);
    return true;
  }

  getPath(slug) {
    if (!this._index.has(slug)) return [];
    const path = [];
    let cur = this._index.get(slug);
    while (cur && cur.slug !== this._root.slug) {
      path.push(cur.slug);
      cur = cur.parent ? this._index.get(cur.parent) : null;
    }
    return path.reverse();
  }

  getSubtreeSlugs(slug) {
    const start = this._index.get(slug);
    if (!start) return [];
    const result = [];
    const stack = [start];
    while (stack.length > 0) {
      const node = stack.pop();
      result.push(node.slug);
      for (let i = node.children.length - 1; i >= 0; i--) {
        stack.push(node.children[i]);
      }
    }
    return result;
  }
}
