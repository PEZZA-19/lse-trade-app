#!/usr/bin/env node
// S5 performance budget: fails when the web app's first load grows past the agreed size.
// Run after `pnpm build` (part of `pnpm check`). Sizes are gzipped, as a phone downloads them.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const dist = join(import.meta.dirname, '..', 'apps', 'web', 'dist');
const BUDGET = {
  firstLoadJs: 200 * 1024, // the entry script and everything it preloads
  firstLoadCss: 40 * 1024,
  anyChunk: 150 * 1024, // a screen loaded later
  pdfChunk: 600 * 1024, // the PDF maker and reader, loaded only when making or reading a PDF
};
const isPdf = (f) => /^pdf(js)?-/.test(f);

const gz = (file) => gzipSync(readFileSync(join(dist, file))).length;
const kb = (n) => (n / 1024).toFixed(1) + ' KB';

let html;
try {
  html = readFileSync(join(dist, 'index.html'), 'utf8');
} catch {
  console.error('bundle budget: apps/web/dist/index.html not found; run pnpm build first.');
  process.exit(1);
}
const attr = (re) => [...html.matchAll(re)].map((m) => m[1].replace(/^\//, ''));
const firstJs = new Set([
  ...attr(/<script[^>]+type="module"[^>]+src="([^"]+)"/g),
  ...attr(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"/g),
]);
const firstCss = new Set(attr(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g));

const jsTotal = [...firstJs].reduce((t, f) => t + gz(f), 0);
const cssTotal = [...firstCss].reduce((t, f) => t + gz(f), 0);
const chunks = readdirSync(join(dist, 'assets'))
  .filter((f) => f.endsWith('.js'))
  .map((f) => ({ f, size: gz(join('assets', f)) }))
  .sort((a, b) => b.size - a.size);
const biggestLazy = chunks.find((c) => !firstJs.has('assets/' + c.f) && !isPdf(c.f));

const problems = [];
if (jsTotal > BUDGET.firstLoadJs)
  problems.push('first-load JS ' + kb(jsTotal) + ' is over ' + kb(BUDGET.firstLoadJs));
if (cssTotal > BUDGET.firstLoadCss)
  problems.push('first-load CSS ' + kb(cssTotal) + ' is over ' + kb(BUDGET.firstLoadCss));
for (const c of chunks) {
  if (firstJs.has('assets/' + c.f)) continue; // counted in the first load
  const max = isPdf(c.f) ? BUDGET.pdfChunk : BUDGET.anyChunk;
  if (c.size > max) problems.push(c.f + ' ' + kb(c.size) + ' is over ' + kb(max));
}

console.log(
  'bundle budget: first-load JS ' +
    kb(jsTotal) +
    ' / ' +
    kb(BUDGET.firstLoadJs) +
    ', CSS ' +
    kb(cssTotal) +
    ' / ' +
    kb(BUDGET.firstLoadCss) +
    (biggestLazy ? ', biggest later chunk ' + biggestLazy.f + ' ' + kb(biggestLazy.size) : ''),
);
if (problems.length) {
  for (const p of problems) console.error('  over budget: ' + p);
  process.exit(1);
}
