import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const EXPECTED_SHA256 = '7a7387cd1f32cee01bc3374571fd61b15547c210f067585654d0f5479319d14b';
const indexPath = path.resolve(process.cwd(), 'index.html');

describe('Phase 0 baseline integrity', () => {
  it('matches the recorded SHA-256 baseline hash for index.html', () => {
    const content = fs.readFileSync(indexPath);
    const hash = crypto.createHash('sha256').update(content).digest('hex');
    expect(hash).toBe(EXPECTED_SHA256);
  });

  it('parses index.html in jsdom with expected title and landmark elements', () => {
    const html = fs.readFileSync(indexPath, 'utf-8');
    document.documentElement.innerHTML = html;

    expect(document.title).toBe('dollhouse :: made 4 the internet');
    expect(document.getElementById('new-arrivals')).not.toBeNull();
    expect(document.getElementById('start-menu')).not.toBeNull();
    expect(document.getElementById('live-clock')).not.toBeNull();
    expect(document.getElementById('search-input')).not.toBeNull();
  });
});
