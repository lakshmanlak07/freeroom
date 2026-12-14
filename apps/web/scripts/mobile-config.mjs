/**
 * Native-app build step: write dist/config.json for the bundled SPA (the web app gets it from
 * CloudFront at runtime; the native app has no CloudFront in front of it).
 *
 *   FREEROOM_WEB_URL=https://<prod CloudFront or domain> node scripts/mobile-config.mjs
 *
 * Takes the deployed site's own /config.json, makes the API URL absolute (the web app reaches it
 * same-origin as /api), turns on the campus picker (one app for every campus), and forces demo
 * mode off. Fails loudly rather than shipping an app that points nowhere.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const web = (process.env.FREEROOM_WEB_URL ?? '').replace(/\/$/, '');
if (!/^https:\/\//.test(web)) {
  console.error('Set FREEROOM_WEB_URL to the production site (https://…)');
  process.exit(1);
}
const res = await fetch(`${web}/config.json`, { cache: 'no-store' });
if (!res.ok) throw new Error(`${web}/config.json → HTTP ${res.status}`);
const cfg = await res.json();
if (cfg.demoMode) throw new Error('Refusing to build the store app against a demo deployment');

const apiUrl = new URL(cfg.apiUrl ?? '/api', `${web}/`).toString().replace(/\/$/, '');
const out = {
  ...cfg,
  apiUrl,
  demoMode: false,
  features: { ...(cfg.features ?? {}), campusPicker: true },
};
const file = fileURLToPath(new URL('../dist/config.json', import.meta.url));
writeFileSync(file, JSON.stringify(out, null, 2));
console.log(`wrote ${file}: api ${apiUrl}, campus picker on`);
