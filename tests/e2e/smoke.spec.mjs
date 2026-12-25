/**
 * Minimal browser E2E smoke script (Phase 6 / T-01).
 *
 * Run against a running dev/preview server with Playwright installed:
 *   APP_URL=http://localhost:3000 node tests/e2e/smoke.spec.mjs
 */
import assert from 'node:assert/strict';

const APP_URL = process.env.APP_URL || 'http://localhost:3000';
const VIEWPORTS = [
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'desktop-1366', width: 1366, height: 768 },
];

async function run() {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(600);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      assert.ok(overflow <= 2, `${vp.name} horizontal overflow detected: ${overflow}px`);

      // Verify core IndexedDB API works cleanly in the real browser engine.
      const idbOk = await page.evaluate(async () => {
        if (typeof indexedDB === 'undefined') return false;
        return new Promise((resolve) => {
          const req = indexedDB.open('karmyatra-smoke-check', 1);
          req.onsuccess = () => {
            req.result.close();
            indexedDB.deleteDatabase('karmyatra-smoke-check');
            resolve(true);
          };
          req.onerror = () => resolve(false);
        });
      });
      assert.equal(idbOk, true, `${vp.name} IndexedDB round-trip failed`);
    }

    assert.equal(consoleErrors.length, 0, `Unexpected console errors: ${consoleErrors.join('; ')}`);
    console.log('E2E smoke passed for viewports:', VIEWPORTS.map((v) => v.name).join(', '));
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
