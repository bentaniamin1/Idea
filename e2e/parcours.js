// Test d'intégration de bout en bout, dans un vrai navigateur (Playwright).
// Lancement : npm run test:e2e   (nécessite Playwright : npm i -D playwright && npx playwright install chromium)
//
// Scénarios :
//  1. Serveur Node : Alice se connecte (Google, simulé), Bob se connecte par SMS (simulé) ;
//     Alice demande de l'aide, Bob reçoit l'alerte, accepte, voit la fiche santé, arrive ; Alice clôture.
//  2. Sans serveur (comme sur Netlify / dans l'appli) : mode découverte avec voisins simulés.
//  3. Thème sombre et largeur bureau : pas de débordement horizontal.
// Options : E2E_SCREENSHOTS=dossier (captures).

import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server/index.js';

const { chromium } = await import('playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.E2E_SCREENSHOTS;

const listen = (srv) => new Promise((r) => srv.listen(0, () => r(`http://localhost:${srv.address().port}`)));

/** Serveur de fichiers statiques sans API, comme Netlify. */
function staticServer() {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
  return http.createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    try {
      const file = join(ROOT, 'public', path === '/' ? 'index.html' : path);
      if (!file.startsWith(join(ROOT, 'public'))) throw new Error();
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404, { 'Content-Type': 'text/html' }); res.end('<h1>404</h1>'); }
  });
}

async function newContext(browser, { dark = false, width = 390, height = 844 } = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height }, colorScheme: dark ? 'dark' : 'light',
    geolocation: { latitude: 48.8566, longitude: 2.3522 }, permissions: ['geolocation'],
  });
  return ctx;
}

async function openPage(ctx, url, errors, label) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  await page.goto(url);
  return page;
}

const shot = (page, name) => SHOTS && page.screenshot({ path: join(SHOTS, `${name}.png`) });

async function signUp(page, { via, name, skill, blood }) {
  if (via === 'phone') {
    await page.fill('#f-phone', '06 12 34 56 78');
    await page.click('#phone-send');
    await page.waitForSelector('#code-form:not(.hidden)');
    assert.match(await page.textContent('#code-to'), /^\+336/);
    await page.fill('#f-code', '000000');
    await page.click('#code-form button[type=submit]');
    await page.waitForSelector('#toast:not(.hidden)');
    assert.match(await page.textContent('#toast'), /Code incorrect/);
    await page.fill('#f-code', '123456');
    await page.click('#code-form button[type=submit]');
  } else {
    await page.click(`[data-provider=${via}]`);
  }
  await page.waitForSelector('#profile-form:not(.hidden)');
  await page.fill('#f-name', name);
  if (skill) await page.selectOption('#skill-select', skill);
  if (blood) { await page.click('.fold > summary'); await page.fill('#f-blood', blood); }
  await page.click('#profile-form button[type=submit]');
  await page.waitForSelector('#app:not(.hidden)');
}

async function noHorizontalScroll(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `${label} : la page déborde de ${overflow}px horizontalement`);
}

const browser = await chromium.launch();
const errors = [];
let failed = false;
try {
  // ---------- 1. Avec serveur : deux vraies personnes ----------
  const server = createServer();
  const base = await listen(server);
  const aliceCtx = await newContext(browser);
  const bobCtx = await newContext(browser);

  const alice = await openPage(aliceCtx, base, errors, 'alice');
  await alice.waitForSelector('#step-auth');
  await shot(alice, '01-connexion');
  await noHorizontalScroll(alice, 'accueil');
  await signUp(alice, { via: 'google', name: 'Alice', blood: 'A+' });
  assert.match(await alice.textContent('#status-text'), /Connecté/);

  const bob = await openPage(bobCtx, base, errors, 'bob');
  await signUp(bob, { via: 'phone', name: 'Bob', skill: 'secouriste' });
  await bob.click('.tab[data-tab=volunteer]');
  assert.equal(await bob.isChecked('#available-toggle'), true);
  assert.equal(await bob.textContent('.chip.radius.active'), '1 km');

  await alice.click('.chip[data-type=chute]');
  await alice.fill('#note', 'Tombée dans l’escalier');
  await alice.click('#sos-btn');
  await alice.waitForSelector('#countdown:not(.hidden)');
  await shot(alice, '02-compte-a-rebours');
  await alice.click('#countdown-now');
  await alice.waitForSelector('#sos-active:not(.hidden)');

  await bob.waitForSelector('[data-act=accept]', { timeout: 5000 });
  assert.match(await bob.textContent('.incident'), /Chute/);
  assert.match(await bob.textContent('.incident'), /escalier/);
  assert.doesNotMatch(await bob.textContent('.incident'), /A\+/, 'fiche santé cachée avant acceptation');
  assert.equal(await bob.textContent('#badge'), '1');
  await shot(bob, '03-alerte-recue');
  await bob.click('[data-act=accept]');
  await bob.waitForSelector('.medical');
  assert.match(await bob.textContent('.medical'), /A\+/);
  await shot(bob, '04-fiche-sante');

  await alice.waitForSelector('.helper .avatar');
  assert.match(await alice.textContent('#helpers'), /Bob/);
  assert.match(await alice.textContent('#active-title'), /De l’aide arrive/);
  await shot(alice, '05-aide-arrive');

  await bob.click('[data-act=arrived]');
  await alice.waitForFunction(() => document.querySelector('#helpers')?.textContent.includes('Avec vous'));
  await alice.click('[data-close=resolved]');
  await alice.waitForSelector('#sos-idle:not(.hidden)');
  await bob.waitForFunction(() => !document.querySelector('.incident'));
  await noHorizontalScroll(alice, 'application');
  server.closeAllConnections(); server.close();
  console.log('✔ scénario 1 : connexion, alerte, acceptation, arrivée, clôture (serveur)');

  // ---------- 2. Sans serveur : mode découverte ----------
  const statik = staticServer();
  const sbase = await listen(statik);
  const soloCtx = await newContext(browser);
  const solo = await openPage(soloCtx, sbase, errors, 'solo');
  await solo.waitForSelector('#demo-notice:not(.hidden)');
  await signUp(solo, { via: 'apple', name: 'Amin' });
  assert.match(await solo.textContent('#status-text'), /découverte/i);
  await solo.click('.demo > summary');
  await solo.click('#seed-btn');
  await solo.click('#sos-btn');
  await solo.click('#countdown-now');
  await solo.waitForSelector('.helper .avatar', { timeout: 40000 });
  await shot(solo, '06-decouverte-voisins');
  await solo.click('[data-close=resolved]');
  await solo.click('#incident-btn');
  await solo.waitForSelector('[data-act=accept]', { timeout: 5000 });
  await solo.click('[data-act=accept]');
  await solo.waitForSelector('.medical');
  await solo.click('.tab[data-tab=sos]');
  await solo.click('#crash-test');
  await solo.waitForSelector('#countdown:not(.hidden)');
  assert.match(await solo.textContent('#countdown-title'), /Choc/);
  await solo.keyboard.press('Escape'); // accessibilité : Échap annule
  await solo.waitForSelector('#countdown.hidden', { state: 'attached' });
  console.log('✔ scénario 2 : mode découverte sans serveur (voisins simulés, urgence simulée, choc)');

  // ---------- 3. Thème sombre, bureau ----------
  const darkCtx = await newContext(browser, { dark: true });
  const dark = await openPage(darkCtx, sbase, errors, 'sombre');
  await dark.waitForSelector('#step-auth');
  const bg = await dark.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.equal(bg, 'rgb(15, 28, 29)', 'fond sombre appliqué');
  await shot(dark, '07-sombre-connexion');
  await signUp(dark, { via: 'microsoft', name: 'Léa' });
  await dark.click('.tab[data-tab=volunteer]');
  await shot(dark, '08-sombre-volontaire');
  const deskCtx = await newContext(browser, { width: 1280, height: 800 });
  const desk = await openPage(deskCtx, sbase, errors, 'bureau');
  await signUp(desk, { via: 'google', name: 'Karim' });
  await noHorizontalScroll(desk, 'bureau');
  await shot(desk, '09-bureau');
  statik.close();
  console.log('✔ scénario 3 : thème sombre et largeur bureau');

  assert.deepEqual(errors, [], 'aucune erreur JavaScript');
} catch (err) {
  failed = true;
  console.error('✘', err.message);
  if (errors.length) console.error('Erreurs JavaScript :', errors);
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
