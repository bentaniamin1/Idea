// Client Sentinelle : connexion, appel à l'aide, entraide, détection de choc, carte temps réel (MapLibre GL).

import { createMap } from './map.js';
import { createTransport } from './transport.js';
import { createAuth, authErrorMessage, toE164, PROVIDER_LABELS } from './auth.js';

const $ = (s) => document.querySelector(s);
const DEFAULT_POS = { lat: 48.8566, lng: 2.3522 }; // Paris si la géolocalisation est refusée
const CRASH_THRESHOLD = 4 * 9.81; // ~4 g
const CRASH_COUNTDOWN = 15;
const SOS_COUNTDOWN = 5;
const ACTIVE = ['open', 'covered'];

const state = {
  meta: null, me: null, pos: null, selectedType: 'malaise',
  myAlert: null, incoming: new Map(), placing: false, simulated: [], tab: 'sos', manualPos: false,
};

const store = {
  get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage indisponible */ } },
};

// Serveur si disponible, sinon moteur dans le navigateur (mode découverte, ex. Netlify). Voir transport.js.
let transport;
let auth;
const api = (path, body) => transport.api(path, body);

// ---------- Petits utilitaires d'interface ----------

function toast(msg, ms = 3500) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), ms);
}

function setStatus(text, kind = '') {
  $('#status-text').textContent = text;
  $('#status-pill').className = `pill ${kind}`;
}

const fmtDist = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${m} m`);
const fmtRadius = (m) => (m >= 1000 ? `${String(m / 1000).replace('.', ',')} km` : `${m} m`);
const fmtTime = (t) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initial = (name) => (String(name ?? '').trim()[0] ?? '?').toUpperCase();
const firstName = (name) => String(name ?? '').replace(/\s*\(démo\)$/, '');
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
/** Temps et distance d'un voisin : « À côté » quand il est déjà là. */
const etaLabel = (h) => (h.status === 'arrived' ? 'Avec vous' : h.distance < 40 ? 'À côté' : `${h.eta} min<small>${fmtDist(h.distance)}</small>`);

// ---------- Alerte sonore / vibration / notification ----------

function beep() {
  try {
    const ctx = new AudioContext();
    [0, 0.25, 0.5].forEach((t) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.2, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.2);
    });
  } catch { /* audio indisponible */ }
  navigator.vibrate?.([300, 100, 300, 100, 600]);
}

function systemNotify(title, body) {
  try {
    if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, icon: 'icons/icon-192.png' });
  } catch { /* notifications indisponibles (page intégrée, certaines WebView) */ }
}

// ---------- Carte ----------

const TEAL = '#0E6E73';
const CORAL = '#F2545B';
let map = null;

function initMap() {
  map = createMap($('#map'), { ...state.pos, zoom: 16 });
  if (!map) return;
  map.setMe(state.pos);
  // Le panneau recouvre le bas de la carte (mobile) ou la gauche (bureau) : on centre dans la zone visible.
  const sheet = document.querySelector('.sheet');
  const pad = () => {
    const wide = window.matchMedia('(min-width: 760px)').matches;
    map.setPadding(wide ? { top: 0, bottom: 0, left: sheet.offsetWidth + 16, right: 0 } : { top: 70, bottom: sheet.offsetHeight, left: 0, right: 0 });
  };
  pad();
  map.setView(state.pos, 16); // centré dans la partie visible, au-dessus du panneau
  new ResizeObserver(pad).observe(sheet);
  window.addEventListener('resize', () => map.invalidate());
  map.onClick((pos) => {
    if (!state.placing) return;
    state.placing = false;
    $('#move-btn').textContent = 'Placer ma position';
    setStatus('Position placée à la main', 'demo');
    setPosition(pos, true);
  });
}

function redraw() {
  if (!map) return;
  const points = [];
  const routes = [];
  const a = state.myAlert;
  const active = a && ACTIVE.includes(a.status);
  const busy = new Set(active ? a.helpers.map((h) => h.id) : []);
  for (const u of state.simulated) {
    if (!busy.has(u.id)) points.push({ id: `u:${u.id}`, lat: u.lat, lng: u.lng, cls: 'idle', label: `${firstName(u.name)} · ${u.skillLabel}` });
  }
  if (active) {
    points.push({ id: `a:${a.id}`, lat: a.lat, lng: a.lng, cls: 'alert', label: 'Votre alerte' });
    for (const h of a.helpers) {
      points.push({ id: `u:${h.id}`, lat: h.lat, lng: h.lng, cls: 'helper', text: initial(h.name),
        label: `${firstName(h.name)} · ${h.status === 'arrived' ? 'sur place' : `${h.eta} min`}` });
      routes.push({ from: h, to: a, color: TEAL });
    }
  }
  for (const inc of state.incoming.values()) {
    if (!ACTIVE.includes(inc.status) || ['declined', 'abandoned'].includes(inc.myStatus)) continue;
    points.push({ id: `a:${inc.id}`, lat: inc.lat, lng: inc.lng, cls: 'alert', label: inc.typeLabel });
    routes.push({ from: state.pos, to: inc, color: CORAL });
  }
  map.render({ points, routes });
  // Cercle de la zone d'alerte : visible dans l'onglet « Je peux aider » quand on est disponible.
  map.setZone(state.tab === 'volunteer' && state.me?.available ? state.pos : null, state.me?.alertRadius);
}

// ---------- Rayon d'alerte choisi par le volontaire ----------

function renderAvailability() {
  const r = state.me.alertRadius;
  $('#available-toggle').checked = state.me.available;
  $('#available-sub').textContent = state.me.available ? 'Vos voisins peuvent compter sur vous' : 'Vous ne recevez pas d’alertes';
  $('#radius-chips').innerHTML = state.meta.alertRadii
    .map((m) => `<button class="chip radius ${m === r ? 'active' : ''}" data-radius="${m}" aria-pressed="${m === r}">${fmtRadius(m)}</button>`).join('');
  const walk = Math.round(r / 80);
  $('#radius-help').textContent = state.me.available
    ? `Environ ${walk >= 60 ? `${String(Math.round(walk / 6) / 10).replace('.', ',')} h` : `${walk} min`} à pied. Personne ne vous sollicitera au-delà.`
    : 'Activez « Disponible pour aider » pour recevoir des alertes.';
  $('#radius-box').classList.toggle('off', !state.me.available);
  renderIncoming();
}

async function updatePrefs(prefs) {
  state.me = await api(`/api/users/${state.me.id}/availability`, prefs);
  const saved = store.get('sentinelle:profile');
  if (saved) store.set('sentinelle:profile', { ...saved, available: state.me.available, alertRadius: state.me.alertRadius });
  renderAvailability(); redraw();
}

// ---------- Position ----------

async function setPosition(pos, manual = false) {
  state.pos = pos;
  map?.setMe(pos);
  if (manual) map?.panTo(pos);
  if (state.me) await api(`/api/users/${state.me.id}/location`, pos).catch(() => {});
  redraw();
}

function startGeolocation() {
  return new Promise((resolve) => {
    const fallback = () => { state.manualPos = true; state.posNote = 'demo'; resolve({ ...DEFAULT_POS }); };
    if (!navigator.geolocation) return fallback();
    let first = true;
    try {
      navigator.geolocation.watchPosition(
        (p) => {
          const pos = { lat: p.coords.latitude, lng: p.coords.longitude };
          if (first) { first = false; state.posNote = `±${Math.round(p.coords.accuracy)} m`; resolve(pos); }
          else if (!state.manualPos) setPosition(pos);
        },
        () => { if (first) { first = false; fallback(); } },
        { enableHighAccuracy: true, timeout: 8000 },
      );
    } catch { fallback(); }
  });
}

// ---------- Flux temps réel ----------

function connectEvents() {
  transport.subscribe(state.me.id, {
    'alert:new': (a) => {
      state.incoming.set(a.id, a);
      beep();
      systemNotify(`${a.typeLabel} à ${fmtDist(a.distance)}`, 'Un voisin a besoin d’aide près de vous.');
      toast(`${a.typeLabel} à ${fmtDist(a.distance)} de vous`);
      renderIncoming(); redraw();
      map?.fit([state.pos, a]);
    },
    'alert:responder': (a) => {
      state.incoming.set(a.id, a);
      renderIncoming(); redraw();
    },
    'alert:update': (a) => {
      const prevHelpers = state.myAlert?.id === a.id ? state.myAlert.helpers.length : 0;
      state.myAlert = a;
      if (a.helpers.length > prevHelpers) {
        navigator.vibrate?.(200);
        toast(`${firstName(a.helpers.at(-1).name)} arrive pour vous aider`);
        map?.fit([a, ...a.helpers]);
      }
      renderMyAlert(); redraw();
    },
    'alert:no_responder': () => {
      beep();
      toast('Personne n’est disponible autour de vous. Appelez le 112 maintenant.', 8000);
    },
  }, {
    onError: () => setStatus('Connexion perdue, reconnexion…', 'lost'),
    onOpen: () => {
      if (transport.mode === 'demo') setStatus(state.posNote === 'demo' ? 'Découverte · position d’exemple (Paris)' : 'Mode découverte', 'demo');
      else setStatus(state.posNote === 'demo' ? 'Connecté · position d’exemple' : `Connecté · localisé ${state.posNote}`, 'ok');
    },
  });
}

// ---------- J'ai besoin d'aide ----------

function renderTypeChips() {
  const box = $('#type-chips');
  box.innerHTML = Object.entries(state.meta.incidentTypes)
    .map(([k, v]) => `<button class="chip ${k === state.selectedType ? 'active' : ''}" data-type="${k}" aria-pressed="${k === state.selectedType}">${esc(v.label)}</button>`).join('');
}

let countdownTimer;
function startCountdown({ seconds, title, text, auto }) {
  const modal = $('#countdown');
  const ring = $('.count-ring');
  let n = seconds;
  const paint = () => { $('#countdown-num').textContent = n; ring.style.setProperty('--p', n / seconds); };
  $('#countdown-title').textContent = title;
  $('#countdown-text').textContent = text;
  paint();
  modal.classList.remove('hidden');
  $('#countdown-cancel').focus();
  if (auto) beep();
  const opener = document.activeElement;
  const stop = () => {
    clearInterval(countdownTimer);
    modal.classList.add('hidden');
    document.removeEventListener('keydown', onKey);
    if (opener?.isConnected) opener.focus(); // on rend le focus à ce qui a ouvert la fenêtre
  };
  const onKey = (e) => { if (e.key === 'Escape') { stop(); toast('Alerte annulée. Tant mieux !'); } };
  document.addEventListener('keydown', onKey);
  const fire = () => { stop(); sendSOS(auto); };
  clearInterval(countdownTimer);
  countdownTimer = setInterval(() => {
    n -= 1;
    paint();
    if (auto) navigator.vibrate?.(150);
    if (n <= 0) fire();
  }, 1000);
  $('#countdown-cancel').onclick = () => { stop(); toast('Alerte annulée. Tant mieux !'); };
  $('#countdown-now').onclick = fire;
}

async function sendSOS(auto = false) {
  try {
    state.myAlert = await api('/api/alerts', {
      userId: state.me.id, type: auto ? 'accident_route' : state.selectedType,
      lat: state.pos.lat, lng: state.pos.lng, note: $('#note').value, auto,
    });
    $('#note').value = '';
    document.querySelector('.tab[data-tab=sos]').click();
    renderMyAlert(); redraw();
    if (state.myAlert.notifiedCount === 0) toast('Recherche de voisins en cours… Appelez aussi le 112.', 6000);
  } catch (err) { toast(err.message); }
}

function renderMyAlert() {
  const a = state.myAlert;
  const active = a && ACTIVE.includes(a.status);
  const starting = active && !$('#sos-idle').classList.contains('hidden');
  $('#sos-idle').classList.toggle('hidden', active);
  if (starting) document.querySelector('.sheet').scrollTop = 0; // l'alerte qui démarre doit être visible tout de suite
  $('#sos-active').classList.toggle('hidden', !active);
  if (!active) return;
  const covered = a.status === 'covered';
  $('.alert-head').classList.toggle('covered', covered);
  $('#active-title').textContent = covered ? 'De l’aide arrive' : `${a.typeLabel} · on cherche vos voisins`;
  $('#active-sub').textContent = plural(a.notifiedCount, 'voisin prévenu', 'voisins prévenus')
    + (covered ? '' : ` · cercle ${Math.min(a.wave, a.totalWaves)} sur ${a.totalWaves}`)
    + (a.contactsNotified ? ` · ${plural(a.contactsNotified, 'proche prévenu', 'proches prévenus')}` : '');
  $('#helpers').innerHTML = a.helpers.length
    ? a.helpers.map((h) => `<li class="helper">
        <span class="avatar" aria-hidden="true">${esc(initial(h.name))}</span>
        <span class="who-txt"><strong>${esc(firstName(h.name))}</strong><br><small>${esc(h.skillLabel)}</small></span>
        <span class="eta">${etaLabel(h)}</span>
      </li>`).join('')
    : '<li class="helper waiting"><span class="who-txt">On attend la réponse d’un voisin…</span></li>';
  $('#timeline').innerHTML = a.timeline.slice().reverse()
    .map((x) => `<li><time>${fmtTime(x.t)}</time> · ${esc(x.text)}</li>`).join('');
}

// ---------- Je peux aider ----------

const EMPTY_ICON = `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M28 36 A28 28 0 0 1 72 36" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" opacity=".5"/><path d="M50 90 C30 77 24 66 24 57 C24 49 30 43 37 43 C42.5 43 47 46 50 51 C53 46 57.5 43 63 43 C70 43 76 49 76 57 C76 66 70 77 50 90 Z" fill="none" stroke="currentColor" stroke-width="5"/></svg>`;

function renderIncoming() {
  const list = [...state.incoming.values()].filter((a) => ACTIVE.includes(a.status) && !['declined', 'abandoned'].includes(a.myStatus));
  const pending = list.filter((a) => a.myStatus === 'notified').length;
  $('#badge').textContent = pending;
  $('#badge').classList.toggle('hidden', pending === 0);
  if (!list.length) {
    $('#incoming').innerHTML = `<div class="empty">${EMPTY_ICON}<strong>Tout est calme autour de vous</strong>
      <span>${state.me?.available ? 'Vous serez prévenu si un voisin a besoin d’aide.' : 'Activez votre disponibilité pour être prévenu.'}</span></div>`;
    return;
  }
  $('#incoming').innerHTML = list.map((a) => {
    const accepted = a.myStatus === 'accepted' || a.myStatus === 'arrived';
    const route = `https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lng}&travelmode=${a.distance <= 1500 ? 'walking' : 'driving'}`;
    const m = a.medical;
    const med = m && (m.bloodType || m.allergies || m.conditions)
      ? `<dl class="medical"><b>Fiche santé</b><dt>Groupe</dt><dd>${esc(m.bloodType) || '—'}</dd><dt>Allergies</dt><dd>${esc(m.allergies) || '—'}</dd><dt>Antécédents</dt><dd>${esc(m.conditions) || '—'}</dd></dl>` : '';
    return `<article class="incident ${accepted ? 'accepted' : ''}">
      <h3>${esc(a.typeLabel)}${a.auto ? ' · choc détecté' : ''}</h3>
      <div class="meta">${a.distance < 40 ? 'Juste à côté de vous' : `À ${fmtDist(a.distance)} · environ ${a.eta} min`} · ${a.coming} sur ${a.needed} en route</div>
      ${a.note ? `<p class="quote">« ${esc(a.note)} »</p>` : ''}
      ${accepted ? `<p><strong>${esc(firstName(a.victimName))}</strong> sait que vous arrivez.</p>${med}` : ''}
      <div class="btns">
        ${a.myStatus === 'notified' ? `<button class="btn teal" data-act="accept" data-id="${a.id}">J’y vais</button>
          <button class="btn ghost" data-act="decline" data-id="${a.id}">Pas possible</button>` : ''}
        ${a.myStatus === 'accepted' ? `<a class="btn teal" href="${route}" target="_blank" rel="noopener">Itinéraire</a>
          <button class="btn ghost" data-act="arrived" data-id="${a.id}">Je suis sur place</button>
          <button class="btn ghost small full" data-act="abandon" data-id="${a.id}">Je ne peux plus venir</button>` : ''}
        ${a.myStatus === 'arrived' ? '<p class="hint full">Merci ! Restez avec la personne jusqu’à l’arrivée des secours.</p>' : ''}
      </div>
    </article>`;
  }).join('');
}

// ---------- Détection de choc ----------

let lastCrash = 0;
function onMotion(e) {
  const a = e.accelerationIncludingGravity;
  if (!a) return;
  const g = Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0);
  if (g > CRASH_THRESHOLD && Date.now() - lastCrash > 60000) {
    lastCrash = Date.now();
    triggerCrash();
  }
}
function triggerCrash() {
  startCountdown({
    seconds: CRASH_COUNTDOWN, auto: true, title: 'Choc violent détecté',
    text: 'Tout va bien ? Sans réponse, vos voisins et vos proches seront prévenus.',
  });
}
async function toggleCrash(on) {
  if (on && typeof DeviceMotionEvent?.requestPermission === 'function') {
    const perm = await DeviceMotionEvent.requestPermission().catch(() => 'denied');
    if (perm !== 'granted') { $('#crash-toggle').checked = false; return toast('Accès aux capteurs refusé.'); }
  }
  if (on) window.addEventListener('devicemotion', onMotion);
  else window.removeEventListener('devicemotion', onMotion);
  toast(on ? 'Détection activée. Gardez l’appli ouverte pendant le trajet.' : 'Détection désactivée.');
}

// ---------- Liaison de l'interface ----------

function bindUI() {
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => { x.classList.toggle('active', x === t); x.setAttribute('aria-selected', x === t); });
    $('#tab-sos').classList.toggle('hidden', t.dataset.tab !== 'sos');
    $('#tab-volunteer').classList.toggle('hidden', t.dataset.tab !== 'volunteer');
    state.tab = t.dataset.tab;
    redraw();
  }));
  $('#type-chips').onclick = (e) => {
    const k = e.target.closest('[data-type]')?.dataset.type;
    if (!k) return;
    state.selectedType = k;
    renderTypeChips();
  };
  $('#sos-btn').onclick = () => startCountdown({
    seconds: SOS_COUNTDOWN, title: state.meta.incidentTypes[state.selectedType].label,
    text: 'Vos voisins les plus proches vont être prévenus.',
  });
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', async () => {
    try {
      state.myAlert = await api(`/api/alerts/${state.myAlert.id}/close`, { userId: state.me.id, outcome: b.dataset.close });
      renderMyAlert(); redraw();
      toast(b.dataset.close === 'resolved' ? 'Prenez soin de vous. Merci à vos voisins !' : 'Alerte arrêtée. Les voisins sont prévenus.');
    } catch (err) { toast(err.message); }
  }));
  $('#incoming').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    btn.disabled = true;
    try {
      const a = await api(`/api/alerts/${btn.dataset.id}/respond`, { userId: state.me.id, action: btn.dataset.act });
      state.incoming.set(a.id, a);
      if (btn.dataset.act === 'accept') toast('Merci ! La personne sait que vous arrivez.');
      renderIncoming(); redraw();
    } catch (err) { btn.disabled = false; toast(err.message); }
  });
  $('#available-toggle').onchange = async (e) => {
    await updatePrefs({ available: e.target.checked });
    toast(state.me.available ? `Vous serez prévenu à moins de ${fmtRadius(state.me.alertRadius)}.` : 'Vous ne recevrez plus d’alertes.');
  };
  $('#radius-chips').onclick = async (e) => {
    const r = Number(e.target.closest('[data-radius]')?.dataset.radius);
    if (!r || r === state.me.alertRadius) return;
    await updatePrefs({ alertRadius: r });
    map?.fit([{ lat: state.pos.lat + r / 111320, lng: state.pos.lng }, { lat: state.pos.lat - r / 111320, lng: state.pos.lng }], 17);
  };
  $('#crash-toggle').onchange = (e) => toggleCrash(e.target.checked);
  $('#crash-test').onclick = triggerCrash;
  $('#seed-btn').onclick = async () => {
    const list = await api('/api/demo/seed', { ...state.pos, count: 8, radius: 1800 });
    state.simulated.push(...list);
    redraw();
    map?.fit([state.pos, ...list]);
    toast('8 voisins fictifs ajoutés. Essayez « Prévenir mes voisins ».');
  };
  $('#incident-btn').onclick = async () => {
    if (!state.me.available) {
      document.querySelector('.tab[data-tab=volunteer]').click();
      return toast('Activez d’abord « Disponible pour aider ».');
    }
    const a = await api('/api/demo/incident', state.pos);
    document.querySelector('.tab[data-tab=volunteer]').click();
    setTimeout(() => {
      if (!state.incoming.has(a.id)) toast('Un voisin fictif a besoin d’aide, mais en dehors de votre distance. Élargissez-la.', 5000);
    }, 600);
  };
  $('#move-btn').onclick = () => {
    state.placing = true; state.manualPos = true;
    $('#move-btn').textContent = 'Touchez la carte…';
  };
}

// ---------- Connexion puis profil ----------

function showProfileStep(user) {
  $('#step-auth').classList.add('hidden');
  $('#profile-form').classList.remove('hidden');
  const nameInput = $('#f-name');
  if (user.name && !nameInput.value) nameInput.value = user.name.split(' ')[0];
  $('#who-name').textContent = user.name || user.email || user.phone || 'Compte créé';
  $('#who-via').textContent = `Connecté avec ${PROVIDER_LABELS[user.provider] ?? user.provider}${auth.mode === 'demo' ? ' (simulé)' : ''}`;
  $('#who-avatar').textContent = initial(user.name || user.email || '☺');
  if (user.phone && !$('#f-contacts').value) $('#f-contacts').placeholder = 'Numéros de vos proches, séparés par des virgules';
  nameInput.focus();
}

function showAuthStep() {
  $('#profile-form').classList.add('hidden');
  $('#step-auth').classList.remove('hidden');
  $('#code-form').classList.add('hidden');
  $('#phone-form').classList.remove('hidden');
}

function bindAuth() {
  $('#auth-buttons').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-provider]');
    if (!btn) return;
    const label = btn.innerHTML;
    btn.disabled = true;
    btn.lastChild.textContent = ' Connexion…';
    try { showProfileStep(await auth.signIn(btn.dataset.provider)); } catch (err) { toast(authErrorMessage(err), 5000); } finally { btn.disabled = false; btn.innerHTML = label; }
  });

  let pending = null;
  $('#phone-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const phone = toE164($('#f-country').value, $('#f-phone').value);
    if (!phone) return toast('Ce numéro n’est pas valide. Exemple : 06 12 34 56 78.');
    const btn = $('#phone-send');
    btn.disabled = true; btn.textContent = 'Envoi du SMS…';
    try {
      pending = await auth.startPhone(phone, { recaptchaContainer: 'recaptcha' });
      $('#code-to').textContent = phone;
      $('#code-hint').textContent = pending.demoCode ? `Mode découverte : aucun SMS n’est envoyé, le code est ${pending.demoCode}.` : 'Le SMS peut mettre une minute à arriver.';
      $('#phone-form').classList.add('hidden');
      $('#code-form').classList.remove('hidden');
      $('#f-code').focus();
    } catch (err) { toast(authErrorMessage(err), 5000); } finally { btn.disabled = false; btn.textContent = 'Recevoir un code par SMS'; }
  });
  $('#code-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { showProfileStep(await pending.confirm($('#f-code').value)); } catch (err) { toast(authErrorMessage(err), 5000); }
  });
  $('#code-back').onclick = showAuthStep;
  $('#sign-out').onclick = async () => { await auth.signOut(); showAuthStep(); };
}

async function start(profile) {
  state.me = await api('/api/users', { ...profile, ...state.pos });
  $('#onboarding').classList.add('hidden');
  $('#app').classList.remove('hidden');
  initMap();
  renderTypeChips();
  bindUI();
  renderAvailability();
  connectEvents();
  try {
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission()?.catch?.(() => {});
  } catch { /* notifications indisponibles (page intégrée) */ }
}

// Installation hors ligne (navigateur uniquement : inutile dans les applis natives, qui embarquent déjà les fichiers).
if ('serviceWorker' in navigator && !window.Capacitor?.isNativePlatform?.() && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => { /* page intégrée ou navigation privée */ });
}

(async function boot() {
  auth = await createAuth();
  transport = await createTransport({ getToken: () => auth.getIdToken() });
  state.meta = transport.meta;
  if (transport.mode === 'demo' || auth.mode === 'demo') $('#demo-notice').classList.remove('hidden');
  $('#radius-select').innerHTML = state.meta.alertRadii
    .map((m) => `<option value="${m}" ${m === state.meta.defaultAlertRadius ? 'selected' : ''}>${fmtRadius(m)}</option>`).join('');
  $('#skill-select').innerHTML = Object.entries(state.meta.skills).map(([k, v]) => `<option value="${k}" ${k === 'citoyen' ? 'selected' : ''}>${v.label}</option>`).join('');
  const form = $('#profile-form');
  const saved = store.get('sentinelle:profile');
  if (saved) {
    for (const [k, v] of Object.entries(saved)) {
      const el = form.elements[k];
      if (!el) continue;
      if (el.type === 'checkbox') el.checked = !!v; else el.value = Array.isArray(v) ? v.join(', ') : v;
    }
  }
  bindAuth();
  if (auth.user) showProfileStep(auth.user);
  const posPromise = startGeolocation();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const profile = {
      name: f.get('name').trim(), skill: f.get('skill'), available: f.get('available') === 'on',
      alertRadius: Number(f.get('alertRadius')),
      medical: { bloodType: f.get('bloodType'), allergies: f.get('allergies'), conditions: f.get('conditions') },
      contacts: f.get('contacts').split(',').map((s) => s.trim()).filter(Boolean),
    };
    store.set('sentinelle:profile', { ...profile, ...profile.medical });
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Localisation…';
    state.pos = await posPromise;
    try { await start(profile); } catch (err) { toast(err.message); btn.disabled = false; btn.textContent = 'Rejoindre mon quartier'; }
  });
})();
