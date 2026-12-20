import fs from 'node:fs';
import path from 'node:path';

export const BASELINE_DIR = path.resolve(process.cwd(), 'tests/e2e/baselines');
export const RUNTIME_SCREENSHOT_DIR = path.resolve(process.cwd(), 'test-results/screenshots');

export async function saveE2eScreenshot(page, filename, options = {}) {
  const baselinePath = path.join(BASELINE_DIR, filename);
  const shouldUpdateBaseline = process.env.UPDATE_BASELINES === '1' || !fs.existsSync(baselinePath);

  if (shouldUpdateBaseline) {
    fs.mkdirSync(BASELINE_DIR, { recursive: true });
    await page.screenshot({ ...options, path: baselinePath });
    return baselinePath;
  }

  fs.mkdirSync(RUNTIME_SCREENSHOT_DIR, { recursive: true });
  const runtimePath = path.join(RUNTIME_SCREENSHOT_DIR, filename);
  await page.screenshot({ ...options, path: runtimePath });
  return runtimePath;
}
