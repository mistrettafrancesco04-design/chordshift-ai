// Draws the Jarvis icon (dark tile, glowing blue ring and core) and writes PNGs.
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const page = await browser.newPage();
mkdirSync('jarvis/icons', { recursive: true });
for (const size of [180, 512]) {
  const data = await page.evaluate((S) => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const x = c.getContext('2d');
    const u = S / 100;
    const bg = x.createRadialGradient(50 * u, 55 * u, 0, 50 * u, 50 * u, 75 * u);
    bg.addColorStop(0, '#0d2550');
    bg.addColorStop(1, '#03050b');
    x.fillStyle = bg;
    x.fillRect(0, 0, S, S);
    // Ring segments
    x.lineCap = 'round';
    x.shadowColor = '#38c6ff';
    x.shadowBlur = 6 * u;
    x.strokeStyle = '#38c6ff';
    x.lineWidth = 4 * u;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
      x.beginPath();
      x.arc(50 * u, 50 * u, 33 * u, a + 0.12, a + Math.PI / 3 - 0.12);
      x.stroke();
    }
    x.strokeStyle = 'rgba(56,198,255,0.45)';
    x.lineWidth = 1.5 * u;
    x.beginPath();
    x.arc(50 * u, 50 * u, 25 * u, 0, Math.PI * 2);
    x.stroke();
    // Core
    const g = x.createRadialGradient(45 * u, 45 * u, 0, 50 * u, 50 * u, 18 * u);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, '#8ee8ff');
    g.addColorStop(0.75, '#38a0ff');
    g.addColorStop(1, 'rgba(42,107,255,0)');
    x.shadowBlur = 14 * u;
    x.fillStyle = g;
    x.beginPath();
    x.arc(50 * u, 50 * u, 18 * u, 0, Math.PI * 2);
    x.fill();
    return c.toDataURL('image/png').split(',')[1];
  }, size);
  writeFileSync(`jarvis/icons/icon-${size}.png`, Buffer.from(data, 'base64'));
  console.log(`jarvis/icons/icon-${size}.png`);
}
await browser.close();
