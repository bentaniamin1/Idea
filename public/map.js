// Couche carte basée sur Leaflet (embarqué dans vendor/leaflet, aucun CDN nécessaire),
// partagée par l'application et la vue entreprise.
// Fond de carte : tuiles OpenStreetMap, adoucies en clair et en version nuit en sombre. Réglable dans config.js.
// Si les tuiles ne chargent pas (hors ligne), un quadrillage reste visible sous les marqueurs.

import { MAP_TILES } from './config.js';

const prefersDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches && document.documentElement.dataset.theme !== 'light';

/** Taille (px) de chaque type de marqueur, pour centrer l'icône exactement sur le point. */
const SIZES = { me: 20, alert: 30, helper: 28, idle: 14 };

/**
 * Crée une carte. Renvoie null si Leaflet n'a pas pu être chargé
 * (l'appel à l'aide doit continuer de fonctionner sans carte).
 */
export function createMap(container, { lat, lng, zoom = 15, controls = false } = {}) {
  const L = window.L;
  if (!L) {
    container.innerHTML = '<p class="hint center" style="padding-top:30vh">Carte indisponible. L’alerte fonctionne quand même.</p>';
    return null;
  }

  const map = L.map(container, { zoomControl: controls, attributionControl: true, zoomSnap: 1, maxZoom: MAP_TILES.maxZoom ?? 19, minZoom: MAP_TILES.minZoom ?? 3 })
    .setView([lat, lng], zoom);
  map.attributionControl.setPrefix(false);

  // Fond de carte, qui suit le thème clair / sombre de l'appareil.
  let tiles = null;
  const setTiles = () => {
    const url = prefersDark() ? MAP_TILES.dark : MAP_TILES.light;
    if (tiles?._url === url) return;
    tiles?.remove();
    tiles = L.tileLayer(url, {
      maxZoom: MAP_TILES.maxZoom ?? 19, subdomains: MAP_TILES.subdomains || 'abc', attribution: MAP_TILES.attribution,
      className: MAP_TILES.filter ? 'map-tiles' : '',
    }).addTo(map);
  };
  setTiles();
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', setTiles);

  // Zone masquée par l'interface : la carte se centre dans la partie visible.
  let padding = { top: 0, bottom: 0, left: 0, right: 0 };
  /** Centre géographique → centre de la zone visible, en tenant compte du panneau. */
  const shifted = (latlng, z = map.getZoom()) => {
    const pt = map.project(latlng, z).add([(padding.right - padding.left) / 2, (padding.bottom - padding.top) / 2]);
    return map.unproject(pt, z);
  };

  // Calques : trajets (dessous), cercle de la zone d'alerte, puis marqueurs.
  const routeLayer = L.layerGroup().addTo(map);
  let zone = null;
  const markers = new Map(); // id -> { marker, cls, text, label }

  const icon = (cls, text) => L.divIcon({
    className: 'marker-wrap',
    html: `<div class="marker mk-${cls}">${text ? String(text).replace(/[&<>"']/g, '') : ''}</div>`,
    iconSize: [SIZES[cls], SIZES[cls]],
    iconAnchor: [SIZES[cls] / 2, SIZES[cls] / 2],
  });
  /** Bulle d'info construite en texte (jamais en HTML) : les prénoms viennent des utilisateurs. */
  const popupFor = (label) => { const el = document.createElement('span'); el.textContent = label ?? ''; return el; };

  const upsert = (id, { lat, lng, cls, label, text }) => {
    const prev = markers.get(id);
    if (!prev) {
      const marker = L.marker([lat, lng], { icon: icon(cls, text), keyboard: false, title: label ?? '' })
        .bindPopup(popupFor(label), { closeButton: false, offset: [0, -SIZES[cls] / 2] }).addTo(map);
      markers.set(id, { marker, cls, text, label });
      return;
    }
    prev.marker.setLatLng([lat, lng]);
    if (prev.cls !== cls || prev.text !== text) { prev.marker.setIcon(icon(cls, text)); prev.cls = cls; prev.text = text; }
    if (prev.label !== label) { prev.marker.setPopupContent(popupFor(label)); prev.label = label; }
  };

  let me = null;

  return {
    raw: map,
    /** Marqueur « vous ». */
    setMe(pos) {
      if (!me) me = L.marker([pos.lat, pos.lng], { icon: icon('me'), keyboard: false, zIndexOffset: -100 }).bindPopup(popupFor('Vous'), { closeButton: false }).addTo(map);
      else me.setLatLng([pos.lat, pos.lng]);
    },
    /** Synchronise les marqueurs (hors « vous ») et les trajets. Chaque point a un `id` stable. */
    render({ points = [], routes = [] }) {
      const seen = new Set();
      for (const p of points) { seen.add(p.id); upsert(p.id, p); }
      for (const [id, entry] of markers) {
        if (!seen.has(id)) { entry.marker.remove(); markers.delete(id); }
      }
      routeLayer.clearLayers();
      for (const { from, to, color } of routes) {
        L.polyline([[from.lat, from.lng], [to.lat, to.lng]], { color, weight: 4, opacity: 0.9, dashArray: '1 9', lineCap: 'round', interactive: false }).addTo(routeLayer);
      }
    },
    /** Affiche (ou masque avec null) le cercle « je suis alerté jusqu'ici ». */
    setZone(center, meters) {
      if (!center || !meters) { zone?.remove(); zone = null; return; }
      if (!zone) zone = L.circle([center.lat, center.lng], { radius: meters, color: '#0E6E73', weight: 1.5, dashArray: '4 6', fillColor: '#0E6E73', fillOpacity: 0.08, interactive: false }).addTo(map);
      else { zone.setLatLng([center.lat, center.lng]); zone.setRadius(meters); }
    },
    /** Zone masquée par l'interface (panneau du bas, barre latérale). */
    setPadding(p) {
      padding = { top: 0, bottom: 0, left: 0, right: 0, ...p };
      // Les mentions légales du fond de carte restent visibles au-dessus du panneau.
      const corner = container.querySelector('.leaflet-bottom.leaflet-right');
      if (corner) corner.style.bottom = `${padding.bottom}px`;
    },
    onClick(cb) { map.on('click', (e) => cb({ lat: e.latlng.lat, lng: e.latlng.lng })); },
    panTo(pos) { map.panTo(shifted([pos.lat, pos.lng])); },
    setView(pos, zoom) { map.setView(shifted([pos.lat, pos.lng], zoom), zoom); },
    /** Cadre la carte pour montrer tous les points, dans la zone visible. */
    fit(points, maxZoom = 16) {
      if (!points.length) return;
      const bounds = L.latLngBounds(points.map((p) => [p.lat, p.lng]));
      map.fitBounds(bounds, {
        paddingTopLeft: [padding.left + 50, padding.top + 50],
        paddingBottomRight: [padding.right + 50, padding.bottom + 50],
        maxZoom,
      });
    },
    /** À appeler quand la taille du conteneur change. */
    invalidate() { map.invalidateSize(); },
  };
}
