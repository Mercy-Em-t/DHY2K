class TrieNode {
  constructor() {
    this.children = new Map();
    this.productIds = new Set();
  }
}

export class PrefixTrie {
  constructor() {
    this.root = new TrieNode();
  }

  insert(term, productId) {
    if (typeof term !== 'string' || !productId) return;
    const normalized = term.trim().toLowerCase();
    if (!normalized) return;
    let node = this.root;
    for (const ch of normalized) {
      if (!node.children.has(ch)) {
        node.children.set(ch, new TrieNode());
      }
      node = node.children.get(ch);
      node.productIds.add(productId);
    }
  }

  searchPrefix(prefix) {
    if (typeof prefix !== 'string') return [];
    const normalized = prefix.trim().toLowerCase();
    if (!normalized) return [];
    let node = this.root;
    for (const ch of normalized) {
      if (!node.children.has(ch)) return [];
      node = node.children.get(ch);
    }
    return [...node.productIds];
  }
}

export function buildCatalogTrie(products = []) {
  const trie = new PrefixTrie();
  for (const product of products) {
    const tokens = new Set();
    const sources = [product.name, product.shortName, product.category, product.sku];
    for (const src of sources) {
      if (typeof src !== 'string') continue;
      tokens.add(src.toLowerCase());
      for (const word of src.toLowerCase().split(/[\s\-()]+/)) {
        if (word) tokens.add(word);
      }
    }
    for (const token of tokens) {
      trie.insert(token, product.id);
    }
  }
  return trie;
}

export function searchAutocomplete(rawQuery, trie, productIndex) {
  const query = typeof rawQuery === 'string' ? rawQuery.trim().toLowerCase() : '';
  if (!query) return [];

  const candidateIds = trie.searchPrefix(query);
  const scored = [];

  for (const id of candidateIds) {
    const product = productIndex.get(id);
    if (!product) continue;

    const title = (product.name || product.title || '').toLowerCase();
    const shortName = (product.shortName || '').toLowerCase();
    const category = (product.category || '').toLowerCase();

    let weight = 0;
    if (title.startsWith(query) || shortName.startsWith(query)) {
      weight += 100;
    } else if (title.includes(query) || shortName.includes(query)) {
      weight += 50;
    } else if (category.includes(query)) {
      weight += 25;
    }

    scored.push({ product, weight });
  }

  scored.sort((a, b) => b.weight - a.weight || (a.product.name || '').localeCompare(b.product.name || ''));
  return scored.map((entry) => entry.product);
}
