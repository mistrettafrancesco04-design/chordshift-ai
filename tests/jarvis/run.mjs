// Browser tests for Jarvis: each tests/jarvis/*.spec.mjs exports `tests` = { name: async (ctx) => {} }.
// The Claude API is never called for real: specs answer api.anthropic.com with recorded-style SSE.
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer } from '../e2e/server.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');

const only = process.argv[2];
const dir = resolve('tests/jarvis');
const specs = readdirSync(dir).filter((f) => f.endsWith('.spec.mjs') && (!only || f.includes(only))).sort();

const server = await startServer('jarvis');
const browser = await chromium.launch();

let failed = 0;
let passed = 0;
for (const file of specs) {
  const mod = await import(resolve(dir, file));
  for (const [name, fn] of Object.entries(mod.tests)) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await fn({ browser, context, page, baseUrl: server.url, assert, errors });
      assert.deepEqual(errors, [], 'page errors');
      console.log(`PASS ${file} › ${name}`);
      passed++;
    } catch (e) {
      console.log(`FAIL ${file} › ${name}\n  ${String(e && e.stack || e).split('\n').slice(0, 8).join('\n  ')}`);
      failed++;
    } finally {
      await context.close();
    }
  }
}
await browser.close();
server.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
