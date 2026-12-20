import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const PHASE0_SHA256 = '7a7387cd1f32cee01bc3374571fd61b15547c210f067585654d0f5479319d14b';
const rootDir = process.cwd();
const indexPath = path.resolve(rootDir, 'index.html');
const baselineDocPath = path.resolve(rootDir, 'docs/phase0-baseline.md');

function listFilesRecursive(dir, ext = '.js') {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full, ext));
    } else if (entry.name.endsWith(ext)) {
      results.push(full);
    }
  }
  return results;
}

describe('Phase 0 baseline record & Phase 1 security hygiene audit', () => {
  it('preserves the recorded Phase 0 SHA-256 baseline hash in docs/phase0-baseline.md', () => {
    const doc = fs.readFileSync(baselineDocPath, 'utf-8');
    expect(doc).toContain(PHASE0_SHA256);
  });

  it('parses refactored index.html in jsdom with expected title and landmark elements', () => {
    const html = fs.readFileSync(indexPath, 'utf-8');
    document.documentElement.innerHTML = html;

    expect(document.title).toBe('dollhouse :: made 4 the internet');
    expect(document.getElementById('new-arrivals')).not.toBeNull();
    expect(document.getElementById('start-menu')).not.toBeNull();
    expect(document.getElementById('live-clock')).not.toBeNull();
    expect(document.getElementById('search-input')).not.toBeNull();
    expect(document.getElementById('currency-toggle')).not.toBeNull();
    expect(document.getElementById('promo-form')).not.toBeNull();
  });

  it('enforces ZERO innerHTML, outerHTML, document.write, eval, new Function, or inline handlers across index.html, apiClient.js, db/, server/, and src/', () => {
    const filesToScan = [
      indexPath,
      path.resolve(rootDir, 'apiClient.js'),
      ...listFilesRecursive(path.resolve(rootDir, 'db'), '.js'),
      ...listFilesRecursive(path.resolve(rootDir, 'server'), '.js'),
      ...listFilesRecursive(path.resolve(rootDir, 'src'), '.js'),
    ];
    const forbidden = [
      /\.innerHTML\b/,
      /\.outerHTML\b/,
      /\bdocument\.write\s*\(/,
      /\beval\s*\(/,
      /\bnew\s+Function\s*\(/,
      /\bonclick\s*=/i,
      /\bonsubmit\s*=/i,
      /\bdangerouslySetInnerHTML\b/,
    ];

    for (const filePath of filesToScan) {
      const content = fs.readFileSync(filePath, 'utf-8');
      for (const pattern of forbidden) {
        expect(pattern.test(content), `Forbidden sink ${pattern} found in ${path.relative(rootDir, filePath)}`).toBe(false);
      }
    }
  });
});
