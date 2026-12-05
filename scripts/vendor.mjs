// Copies third-party browser bundles into scanner/vendor and jarvis/vendor (served as-is, cached offline).
import { copyFileSync, mkdirSync } from 'node:fs';
import { build } from 'esbuild';

const files = [
  ['node_modules/@techstark/opencv-js/dist/opencv.js', 'scanner/vendor/opencv.js'],
  ['node_modules/jspdf/dist/jspdf.umd.min.js', 'scanner/vendor/jspdf.umd.min.js'],
];
mkdirSync('scanner/vendor', { recursive: true });
for (const [from, to] of files) {
  copyFileSync(from, to);
  console.log(`${from} -> ${to}`);
}

// Jarvis: the official Anthropic SDK as one browser ES module.
await build({
  stdin: { contents: "export { default } from '@anthropic-ai/sdk';", resolveDir: process.cwd(), loader: 'js' },
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'safari16',
  minify: true,
  legalComments: 'eof',
  outfile: 'jarvis/vendor/anthropic.js',
});
console.log('@anthropic-ai/sdk -> jarvis/vendor/anthropic.js');
