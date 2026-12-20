import { describe, it, expect } from 'vitest';
import { SEED_CATALOG } from '../../src/data/catalog.js';
import { PLAYLIST_TRACKS } from '../../src/data/playlist.js';
import {
  SkuHashMap,
  buildCatalogTrie,
  searchAutocomplete,
  LRUCache,
  CircularPlaylist,
  WindowZStack,
  CategoryTree,
  PriorityQueue,
} from '../../src/dsa/index.js';

describe('Phase 3 — Core Data Structures & Algorithms (Doc 04)', () => {
  it('SkuHashMap indexes all 12 SKUs with O(1) lookup by id and sku', () => {
    const map = new SkuHashMap(SEED_CATALOG);
    expect(map.size).toBe(12);
    expect(map.has('BAG-001')).toBe(true);
    expect(map.get('BAG-001').id).toBe('starlet-bag');
    expect(map.get('starlet-bag').sku).toBe('BAG-001');
    expect(map.get('nonexistent')).toBeNull();
    expect(map.delete('BAG-001')).toBe(true);
    expect(map.size).toBe(11);
    expect(map.get('starlet-bag')).toBeNull();
  });

  it('PrefixTrie & searchAutocomplete return weighted prefix matches', () => {
    const map = new SkuHashMap(SEED_CATALOG);
    const trie = buildCatalogTrie(SEED_CATALOG);

    expect(searchAutocomplete('', trie, map)).toEqual([]);
    expect(searchAutocomplete('   ', trie, map)).toEqual([]);

    const st = searchAutocomplete('st', trie, map);
    expect(st.length).toBeGreaterThan(0);
    expect(st[0].sku).toBe('BAG-001'); // Starlet Shoulder Bag startsWith 'st' (+100)

    const bag = searchAutocomplete('bag', trie, map);
    expect(bag.map((p) => p.sku)).toContain('BAG-001');
    expect(bag.map((p) => p.sku)).toContain('BAG-002');
  });

  it('LRUCache enforces capacity=15, promotes accessed items, and evicts least-recently-used', () => {
    const cache = new LRUCache(15);
    for (let i = 1; i <= 15; i++) {
      cache.set(`p${i}`, { id: `p${i}` });
    }
    expect(cache.size).toBe(15);
    expect(cache.toArray()[0]).toBe('p15'); // MRU
    expect(cache.toArray()[14]).toBe('p1'); // LRU

    // Adding p16 evicts p1
    cache.set('p16', { id: 'p16' });
    expect(cache.size).toBe(15);
    expect(cache.has('p1')).toBe(false);
    expect(cache.has('p16')).toBe(true);

    // Accessing p2 promotes it to MRU, so p3 becomes LRU and gets evicted next
    expect(cache.get('p2')).toEqual({ id: 'p2' });
    expect(cache.toArray()[0]).toBe('p2');
    cache.set('p17', { id: 'p17' });
    expect(cache.has('p2')).toBe(true);
    expect(cache.has('p3')).toBe(false);
  });

  it('CircularPlaylist traverses 8 tracks bidirectionally with seamless wrap-around', () => {
    const pl = new CircularPlaylist(PLAYLIST_TRACKS, 1);
    expect(pl.current().id).toBe('02');

    expect(pl.selectById('03').title).toBe('internet angel');
    expect(pl.selectByIndex(-1).id).toBe('08');
    expect(pl.next().id).toBe('01'); // wrap 08 -> 01
    expect(pl.prev().id).toBe('08'); // wrap 01 -> 08
    expect(pl.currentIndex).toBe(7);
  });

  it('WindowZStack moves focused window to top (z >= 100) and computes aria-pressed map', () => {
    const stack = new WindowZStack(['win-quicklinks', 'win-msg', 'win-player']);
    stack.focus('win-msg');
    const zMap = stack.getZIndexMap();
    expect(zMap['win-quicklinks']).toBe(100);
    expect(zMap['win-player']).toBe(101);
    expect(zMap['win-msg']).toBe(102);

    const aria = stack.getTaskbarAriaMap();
    expect(aria['win-msg']).toBe('true');
    expect(aria['win-quicklinks']).toBe('false');
    expect(aria['win-player']).toBe('false');
  });

  it('CategoryTree handles N-ary nesting, path resolution, and subtree slugs', () => {
    const tree = new CategoryTree({ slug: 'root', name: 'All' });
    tree.addCategory('root', { slug: 'clothing', name: 'Clothing' });
    tree.addCategory('clothing', { slug: 'tops', name: 'Tops' });
    tree.addCategory('tops', { slug: 'baby-tees', name: 'Baby Tees' });
    tree.addCategory('clothing', { slug: 'hoodies', name: 'Hoodies' });

    expect(tree.getPath('baby-tees')).toEqual(['clothing', 'tops', 'baby-tees']);
    expect(tree.getSubtreeSlugs('clothing')).toEqual(['clothing', 'tops', 'baby-tees', 'hoodies']);
    expect(tree.getPath('missing')).toEqual([]);
  });

  it('PriorityQueue (Binary Min-Heap) dequeues P0 before P1/P2/P3 with FIFO stability', () => {
    const pq = new PriorityQueue();
    pq.push({ id: 'mkt-1' }, 3);
    pq.push({ id: 'crit-1' }, 0);
    pq.push({ id: 'eng-1' }, 2);
    pq.push({ id: 'tx-1' }, 1);
    pq.push({ id: 'crit-2' }, 0);

    const order = [];
    while (pq.size > 0) {
      order.push(pq.pop().id);
    }
    expect(order).toEqual(['crit-1', 'crit-2', 'tx-1', 'eng-1', 'mkt-1']);
  });
});
