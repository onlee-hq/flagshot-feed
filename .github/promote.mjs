// Announces a release once the Chrome Web Store hands it out (21 Dec 2026).
//
// next.json is written at each release; Flagshot reads latest.json only. This job asks the store's own update
// server, the one Chrome asks, which version it gives, and copies next.json over latest.json when it is
// that one or newer. Any doubt (no answer, no version, a file that does not parse) changes nothing.

import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const ID = 'imlkehlidgkeglaokgmhholkmfkmkmpn';
const VERSION = /^\d+(\.\d+){0,3}$/;

export function compare(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 4; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

/** The version in the store's answer, or undefined. */
export function versionIn(xml) {
  const found = /<updatecheck\b[^>]*\sversion="([^"]+)"/.exec(xml)?.[1];
  return found && VERSION.test(found) ? found : undefined;
}

export function decide(next, latest, store) {
  if (!VERSION.test(next?.version ?? '') || !Array.isArray(next.notes)) return 'next.json is not usable';
  if (latest && compare(next.version, latest.version) <= 0) return 'nothing to announce';
  if (!store) return 'the store did not answer';
  return compare(store, next.version) >= 0 ? 'announce' : `the store still gives ${store}`;
}

/** Still in review, or no answer this time: worth asking again. */
export const waiting = (answer) => answer.startsWith('the store');

/**
 * Asks once, or with --wait <minutes> every 5 minutes until the version is there (22 Dec 2026: GitHub ran the
 * 15-minute schedule hours late). Says through GITHUB_OUTPUT whether it is still waiting at the end.
 */
async function main(argv) {
  const at = argv.indexOf('--wait');
  const until = Date.now() + (at >= 0 ? Number(argv[at + 1]) : 0) * 60_000;
  let answer = await once();
  while (waiting(answer) && Date.now() + 300_000 < until) {
    await new Promise((resolve) => setTimeout(resolve, 300_000));
    answer = await once();
  }
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `waiting=${waiting(answer) ? 'yes' : 'no'}\n`);
}

async function once() {
  if (!existsSync('next.json')) return 'no next.json';
  const next = JSON.parse(readFileSync('next.json', 'utf8'));
  const latest = JSON.parse(readFileSync('latest.json', 'utf8'));
  const ask = `https://clients2.google.com/service/update2/crx?response=updatecheck&prodversion=200.0.0.0&acceptformat=crx3&x=${encodeURIComponent(`id=${ID}&v=0.0.0.1&uc`)}`;
  const store = await fetch(ask, { signal: AbortSignal.timeout(20_000) })
    .then(async (r) => (r.ok ? versionIn(await r.text()) : undefined))
    .catch(() => undefined);
  const answer = decide(next, latest, store);
  console.log(JSON.stringify({ next: next.version, latest: latest.version, store: store ?? null, answer }));
  if (answer === 'announce') writeFileSync('latest.json', readFileSync('next.json'));
  return answer;
}

if (process.argv[1]?.endsWith('promote.mjs')) await main(process.argv.slice(2));
