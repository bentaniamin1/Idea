// Client Sentinelle : SOS, volontariat, détection de choc, carte temps réel (MapLibre GL).

import { createMap } from './map.js';
import { createTransport } from './transport.js';

const $ = (s) => document.querySelector(s);
const DEFAULT_POS = { lat: 48.8566, lng: 2.3522 }; // Paris si la géolocalisation est refusée
const CRASH_THRESHOLD = 4 * 9.81; // ~4 g
const CRASH_COUNTDOWN = 15;
const SOS_COUNTDOWN = 5;

const state = {
  meta: null, me: null, pos: null, selectedType: 'accident_route',
  myAlert: null, incoming: new Map(), placing: false, simulated: [], tab: 'sos',
};

const store = {
  get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage indisponible */ } },
};

// Serveur si disponible, sinon moteur dans le navigateur (mode démo, ex. Netlify). Voir transport.js.
let transport;
const api = (path, body) => transport.api(path, body);

function toast(msg, ms = 3500) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), ms);
}

const fmtDist = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);
const fmtRadius = (m) => (m >= 1000 ? `${String(m / 1000).replace('.', ',')} km` : `${m} m`);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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
  if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body });
}

// ---------- Carte ----------

let map = null;

function initMap() {
  map = createMap($('#map'), { ...state.pos, zoom: 15 });
  if (!map) return;
  map.setMe(state.pos);
  // Le panneau recouvre le bas de la carte (mobile) ou la gauche (bureau) : on centre dans la zone visible.
  const sheet = document.querySelector('.sheet');
  const pad = () => {
    const wide = window.matchMedia('(min-width: 760px)').matches;
    map.setPadding(wide ? { top: 0, bottom: 0, left: sheet.offsetWidth + 16, right: 0 } : { top: 40, bottom: sheet.offsetHeight, left: 0, right: 0 });
  };
  pad();
  new ResizeObserver(pad).observe(sheet);
  map.onClick((pos) => {
    if (!state.placing) return;
    state.placing = false;
    $('#move-btn').textContent = 'Placer ma position';
    setPosition(pos, true);
  });
}

const GREEN = '#1f9d55';
const RED = '#d7263d';

function redraw() {
  if (!map) return;
  const points = [];
  const routes = [];
  const a = state.myAlert;
  const active = a && ['open', 'covered'].includes(a.status);
  const busy = new Set(active ? a.helpers.map((h) => h.id) : []);
  for (const u of state.simulated) {
    if (!busy.has(u.id)) points.push({ id: `u:${u.id}`, lat: u.lat, lng: u.lng, cls: 'idle', label: `${u.name} · ${u.skillLabel}` });
  }
  if (active) {
    points.push({ id: `a:${a.id}`, lat: a.lat, lng: a.lng, cls: 'alert', label: 'Votre alerte' });
    for (const h of a.helpers) {
      points.push({ id: `u:${h.id}`, lat: h.lat, lng: h.lng, cls: 'helper', label: `${h.name} · ${h.status === 'arrived' ? 'sur place' : `${h.eta} min`}` });
      routes.push({ from: h, to: a, color: GREEN });
    }
  }
  for (const inc of state.incoming.values()) {
    if (!['open', 'covered'].includes(inc.status)) continue;
    points.push({ id: `a:${inc.id}`, lat: inc.lat, lng: inc.lng, cls: 'alert', label: inc.typeLabel });
    routes.push({ from: state.pos, to: inc, color: RED });
  }
  map.render({ points, routes });
  // Cercle de la zone d'alerte : visible dans l'onglet Volontaire quand on est disponible.
  map.setZone(state.tab === 'volunteer' && state.me?.available ? state.pos : null, state.me?.alertRadius);
}

// ---------- Rayon d'alerte choisi par le volontaire ----------

function renderRadius() {
  const r = state.me.alertRadius;
  $('#radius-chips').innerHTML = state.meta.alertRadii
    .map((m) => `<button class="chip radius ${m === r ? 'active' : ''}" data-radius="${m}">${fmtRadius(m)}</button>`).join('');
  const walk = Math.round(r / 80);
  $('#radius-help').textContent = state.me.available
    ? `Vous ne serez alerté que pour une urgence à moins de ${fmtRadius(r)} (≈ ${walk >= 60 ? `${Math.round(walk / 6) / 10} h` : `${walk} min`} à pied).`
    : 'Activez « Disponible pour aider » pour recevoir des alertes.';
  $('#radius-box').classList.toggle('off', !state.me.available);
}

async function updatePrefs(prefs) {
  state.me = await api(`/api/users/${state.me.id}/availability`, prefs);
  const saved = store.get('sentinelle:profile');
  if (saved) store.set('sentinelle:profile', { ...saved, available: state.me.available, alertRadius: state.me.alertRadius });
  renderRadius(); redraw();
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
    if (!navigator.geolocation) return resolve(fallback());
    let first = true;
    navigator.geolocation.watchPosition(
      (p) => {
        const pos = { lat: p.coords.latitude, lng: p.coords.longitude };
        if (first) { first = false; $('#status-pill').textContent = `Localisé à ±${Math.round(p.coords.accuracy)} m`; resolve(pos); }
        else if (!state.manualPos) setPosition(pos);
      },
      () => { if (first) { first = false; resolve(fallback()); } },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  });
  function fallback() {
    state.manualPos = true;
    $('#status-pill').textContent = 'Position de démo (Paris) — touchez « Placer ma position »';
    return { ...DEFAULT_POS };
  }
}

// ---------- Flux temps réel ----------

function connectEvents() {
  transport.subscribe(state.me.id, {
    'alert:new': (a) => {
      state.incoming.set(a.id, a);
      beep();
      systemNotify(`🚨 ${a.typeLabel} à ${fmtDist(a.distance)}`, 'Quelqu’un a besoin d’aide près de vous.');
      toast(`🚨 ${a.typeLabel} à ${fmtDist(a.distance)} de vous`);
      renderIncoming(); redraw();
      map?.fit([state.pos, a]);
    },
    'alert:responder': (a) => {
      state.incoming.set(a.id, a);
      renderIncoming(); redraw();
    },
    'alert:update': (a) => {
      const prevHelpers = state.myAlert?.helpers.length ?? 0;
      state.myAlert = a;
      if (a.helpers.length > prevHelpers) {
        navigator.vibrate?.(200);
        toast(`✅ ${a.helpers.at(-1).name} arrive pour vous aider`);
        map?.fit([a, ...a.helpers]);
      }
      renderMyAlert(); redraw();
    },
    'alert:no_responder': () => {
      beep();
      toast('Personne n’est disponible à proximité. Appelez le 112 maintenant.', 8000);
    },
  }, {
    onError: () => { $('#status-pill').textContent = 'Connexion perdue, reconnexion…'; },
    onOpen: () => { if (!state.manualPos) $('#status-pill').textContent = transport.mode === 'demo' ? 'Mode démo (cet appareil)' : 'Connecté'; },
  });
}

// ---------- SOS ----------

function renderTypeChips() {
  const box = $('#type-chips');
  box.innerHTML = Object.entries(state.meta.incidentTypes)
    .map(([k, v]) => `<button class="chip ${k === state.selectedType ? 'active' : ''}" data-type="${k}">${esc(v.label)}</button>`).join('');
  box.onclick = (e) => {
    const k = e.target.dataset.type;
    if (!k) return;
    state.selectedType = k;
    renderTypeChips();
  };
}

let countdownTimer;
function startCountdown({ seconds, title, text, auto }) {
  const modal = $('#countdown');
  let n = seconds;
  $('#countdown-title').textContent = title;
  $('#countdown-text').textContent = text;
  $('#countdown-num').textContent = n;
  modal.classList.remove('hidden');
  if (auto) beep();
  const fire = () => { stop(); sendSOS(auto); };
  const stop = () => { clearInterval(countdownTimer); modal.classList.add('hidden'); };
  clearInterval(countdownTimer);
  countdownTimer = setInterval(() => {
    n -= 1;
    $('#countdown-num').textContent = n;
    if (auto) navigator.vibrate?.(150);
    if (n <= 0) fire();
  }, 1000);
  $('#countdown-cancel').onclick = () => { stop(); toast('Alerte annulée.'); };
  $('#countdown-now').onclick = fire;
}

async function sendSOS(auto = false) {
  try {
    state.myAlert = await api('/api/alerts', {
      userId: state.me.id, type: auto ? 'accident_route' : state.selectedType,
      lat: state.pos.lat, lng: state.pos.lng, note: $('#note').value, auto,
    });
    renderMyAlert(); redraw();
    if (state.myAlert.notifiedCount === 0) toast('Recherche de volontaires en cours… Appelez le 112.', 6000);
  } catch (err) { toast(err.message); }
}

function renderMyAlert() {
  const a = state.myAlert;
  const active = a && ['open', 'covered'].includes(a.status);
  $('#sos-idle').classList.toggle('hidden', active);
  $('#sos-active').classList.toggle('hidden', !active);
  if (!active) return;
  $('#active-title').textContent = a.status === 'covered' ? 'Des secours citoyens arrivent' : `${a.typeLabel} — recherche en cours`;
  $('#active-sub').textContent = `${a.notifiedCount} volontaire(s) alerté(s) · vague ${Math.min(a.wave, a.totalWaves)}/${a.totalWaves}`;
  $('#helpers').innerHTML = a.helpers.length
    ? a.helpers.map((h) => `<li><span><strong>${esc(h.name)}</strong><br><span class="hint">${esc(h.skillLabel)}</span></span>
        <span class="eta">${h.status === 'arrived' ? 'Sur place' : `${h.eta} min · ${fmtDist(h.distance)}`}</span></li>`).join('')
    : '<li style="background:var(--bg)"><span class="hint">En attente d’un volontaire…</span></li>';
  $('#timeline').innerHTML = a.timeline.slice().reverse()
    .map((x) => `<li>${new Date(x.t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} — ${esc(x.text)}</li>`).join('');
}

// ---------- Volontaire ----------

function renderIncoming() {
  const list = [...state.incoming.values()].filter((a) => ['open', 'covered'].includes(a.status) && !['declined', 'abandoned'].includes(a.myStatus));
  const pending = list.filter((a) => a.myStatus === 'notified').length;
  $('#badge').textContent = pending;
  $('#badge').classList.toggle('hidden', pending === 0);
  if (!list.length) {
    $('#incoming').innerHTML = '<p class="hint">Aucune alerte pour l’instant. Vous serez prévenu si quelqu’un a besoin d’aide près de vous.</p>';
    return;
  }
  $('#incoming').innerHTML = list.map((a) => {
    const accepted = a.myStatus === 'accepted' || a.myStatus === 'arrived';
    const route = `https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lng}&travelmode=${a.distance <= 1500 ? 'walking' : 'driving'}`;
    const med = a.medical && (a.medical.bloodType || a.medical.allergies || a.medical.conditions)
      ? `<div class="medical"><strong>Fiche médicale</strong><br>Groupe : ${esc(a.medical.bloodType) || '—'}<br>Allergies : ${esc(a.medical.allergies) || '—'}<br>Antécédents : ${esc(a.medical.conditions) || '—'}</div>` : '';
    return `<div class="incident ${accepted ? 'accepted' : ''}">
      <h3>🚨 ${esc(a.typeLabel)}${a.auto ? ' (choc détecté)' : ''}</h3>
      <div class="meta">${fmtDist(a.distance)} · ~${a.eta} min · ${a.coming}/${a.needed} volontaire(s) en route</div>
      ${a.note ? `<p>« ${esc(a.note)} »</p>` : ''}
      ${accepted ? `<p><strong>${esc(a.victimName)}</strong> vous attend.</p>${med}` : ''}
      <div class="btns">
        ${a.myStatus === 'notified' ? `<button class="btn accept" data-act="accept" data-id="${a.id}">J’y vais</button>
          <button class="btn ghost" data-act="decline" data-id="${a.id}">Pas possible</button>` : ''}
        ${a.myStatus === 'accepted' ? `<a class="btn accept" href="${route}" target="_blank" rel="noopener">Itinéraire</a>
          <button class="btn ghost" data-act="arrived" data-id="${a.id}">Je suis sur place</button>
          <button class="btn ghost" data-act="abandon" data-id="${a.id}" style="grid-column:1/-1">Je ne peux plus venir</button>` : ''}
        ${a.myStatus === 'arrived' ? '<p class="hint" style="grid-column:1/-1">Merci ! Restez avec la personne jusqu’à l’arrivée des secours.</p>' : ''}
      </div>
    </div>`;
  }).join('');
}

$('#incoming').addEventListener('click', async (e) => {
  const { act, id } = e.target.dataset;
  if (!act) return;
  try {
    const a = await api(`/api/alerts/${id}/respond`, { userId: state.me.id, action: act });
    state.incoming.set(a.id, a);
    if (act === 'accept') toast('Merci ! La personne sait que vous arrivez.');
    renderIncoming(); redraw();
  } catch (err) { toast(err.message); }
});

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
    text: 'Sans réponse de votre part, une alerte sera envoyée aux volontaires proches et à vos proches.',
  });
}
async function toggleCrash(on) {
  if (on && typeof DeviceMotionEvent?.requestPermission === 'function') {
    const perm = await DeviceMotionEvent.requestPermission().catch(() => 'denied');
    if (perm !== 'granted') { $('#crash-toggle').checked = false; return toast('Accès aux capteurs refusé.'); }
  }
  if (on) window.addEventListener('devicemotion', onMotion);
  else window.removeEventListener('devicemotion', onMotion);
  toast(on ? 'Détection de choc activée.' : 'Détection de choc désactivée.');
}

// ---------- Démarrage ----------

function bindUI() {
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
    $('#tab-sos').classList.toggle('hidden', t.dataset.tab !== 'sos');
    $('#tab-volunteer').classList.toggle('hidden', t.dataset.tab !== 'volunteer');
    state.tab = t.dataset.tab;
    redraw();
  }));
  $('#sos-btn').onclick = () => startCountdown({
    seconds: SOS_COUNTDOWN, title: state.meta.incidentTypes[state.selectedType].label, text: 'Les volontaires à proximité vont être alertés.',
  });
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', async () => {
    try {
      state.myAlert = await api(`/api/alerts/${state.myAlert.id}/close`, { userId: state.me.id, outcome: b.dataset.close });
      renderMyAlert(); redraw();
      toast('Alerte clôturée.');
    } catch (err) { toast(err.message); }
  }));
  $('#available-toggle').checked = state.me.available;
  $('#available-toggle').onchange = async (e) => {
    await updatePrefs({ available: e.target.checked });
    toast(state.me.available ? `Vous serez alerté à moins de ${fmtRadius(state.me.alertRadius)}.` : 'Vous ne recevrez plus d’alertes.');
  };
  renderRadius();
  $('#radius-chips').onclick = async (e) => {
    const r = Number(e.target.dataset.radius);
    if (!r || r === state.me.alertRadius) return;
    await updatePrefs({ alertRadius: r });
    map?.fit([
      { lat: state.pos.lat + r / 111320, lng: state.pos.lng }, { lat: state.pos.lat - r / 111320, lng: state.pos.lng },
    ], 17);
    toast(`Vous serez alerté à moins de ${fmtRadius(r)}.`);
  };
  $('#crash-toggle').onchange = (e) => toggleCrash(e.target.checked);
  $('#crash-test').onclick = triggerCrash;
  $('#seed-btn').onclick = async () => {
    const list = await api('/api/demo/seed', { ...state.pos, count: 8, radius: 1800 });
    state.simulated.push(...list);
    redraw();
    toast('8 volontaires simulés ajoutés autour de vous. Lancez un SOS !');
  };
  $('#incident-btn').onclick = async () => {
    if (!state.me.available) return toast('Activez d’abord « Disponible pour aider » dans l’onglet Volontaire.');
    const a = await api('/api/demo/incident', state.pos);
    document.querySelector('.tab[data-tab=volunteer]').click();
    setTimeout(() => {
      if (!state.incoming.has(a.id)) toast('Une personne fictive a besoin d’aide, mais hors de votre rayon d’alerte. Agrandissez-le !', 5000);
    }, 600);
  };
  $('#move-btn').onclick = () => {
    state.placing = true; state.manualPos = true;
    $('#move-btn').textContent = 'Touchez la carte…';
  };
}

async function start(profile) {
  state.me = await api('/api/users', { ...profile, ...state.pos });
  $('#onboarding').classList.add('hidden');
  $('#app').classList.remove('hidden');
  initMap();
  renderTypeChips();
  bindUI();
  connectEvents();
  try {
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission()?.catch?.(() => {});
  } catch { /* notifications indisponibles (page intégrée) */ }
}

(async function boot() {
  transport = await createTransport();
  state.meta = transport.meta;
  if (transport.mode === 'demo') $('#demo-notice').classList.remove('hidden');
  $('#radius-select').innerHTML = state.meta.alertRadii
    .map((m) => `<option value="${m}" ${m === state.meta.defaultAlertRadius ? 'selected' : ''}>${fmtRadius(m)}</option>`).join('');
  $('#skill-select').innerHTML = Object.entries(state.meta.skills).map(([k, v]) => `<option value="${k}" ${k === 'citoyen' ? 'selected' : ''}>${v.label}</option>`).join('');
  const saved = store.get('sentinelle:profile');
  const form = $('#profile-form');
  if (saved) {
    for (const [k, v] of Object.entries(saved)) {
      const el = form.elements[k];
      if (!el) continue;
      if (el.type === 'checkbox') el.checked = !!v; else el.value = Array.isArray(v) ? v.join(', ') : v;
    }
  }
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
    form.querySelector('button').textContent = 'Localisation…';
    state.pos = await posPromise;
    try { await start(profile); } catch (err) { toast(err.message); form.querySelector('button').textContent = 'Commencer'; }
  });
})();
