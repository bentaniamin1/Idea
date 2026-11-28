// Couche carte basée sur MapLibre GL JS, partagée par l'application et le tableau de bord.
// Fond vectoriel OpenFreeMap (gratuit, sans clé). Repli automatique sur les tuiles raster OpenStreetMap.

const VECTOR_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const RASTER_FALLBACK = {
  version: 8,
  sources: {
    osm: {
      type: 'raster', tileSize: 256, maxzoom: 19,
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    },
  },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
};

const EMPTY = { type: 'FeatureCollection', features: [] };

/**
 * Crée une carte. Renvoie null si MapLibre n'a pas pu être chargé
 * (le SOS doit continuer de fonctionner sans carte).
 */
export function createMap(container, { lat, lng, zoom = 15, controls = false } = {}) {
  const ml = window.maplibregl;
  if (!ml) {
    container.innerHTML = '<p class="hint center" style="padding-top:40vh">Carte indisponible — l’alerte fonctionne quand même.</p>';
    return null;
  }

  const map = new ml.Map({
    container, style: VECTOR_STYLE, center: [lng, lat], zoom,
    attributionControl: { compact: true }, pitchWithRotate: false, dragRotate: false,
  });
  map.touchZoomRotate.disableRotation();
  if (controls) map.addControl(new ml.NavigationControl({ showCompass: false }), 'top-right');

  // Repli si le style vectoriel est injoignable (réseau, pare-feu…)
  // (toute erreur survenant avant le premier chargement du style = style injoignable).
  let styleLoaded = false;
  let fellBack = false;
  const fallback = () => {
    if (styleLoaded || fellBack) return;
    fellBack = true;
    map.setStyle(RASTER_FALLBACK);
  };
  map.once('style.load', () => { styleLoaded = true; });
  map.on('error', fallback);
  setTimeout(fallback, 6000); // style trop lent : on n'attend pas plus pendant une urgence

  // Les lignes (trajets volontaire → victime) sont une source GeoJSON. Elle doit être
  // recréée à chaque changement de style.
  let lines = EMPTY;
  let zone = EMPTY;
  const ensureLineLayer = () => {
    if (!map.getSource('zone')) {
      map.addSource('zone', { type: 'geojson', data: zone });
      map.addLayer({ id: 'zone-fill', type: 'fill', source: 'zone', paint: { 'fill-color': '#2563eb', 'fill-opacity': 0.08 } });
      map.addLayer({ id: 'zone-line', type: 'line', source: 'zone', paint: { 'line-color': '#2563eb', 'line-width': 1.5, 'line-dasharray': [2, 2], 'line-opacity': 0.6 } });
    }
    if (map.getSource('routes')) return;
    map.addSource('routes', { type: 'geojson', data: lines });
    map.addLayer({
      id: 'routes', type: 'line', source: 'routes',
      layout: { 'line-cap': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-dasharray': [1.5, 1.5], 'line-opacity': 0.85 },
    });
  };
  map.on('style.load', ensureLineLayer);

  // Marqueurs indexés par id : on déplace ceux qui existent au lieu de tout recréer,
  // pour que les volontaires « glissent » sur la carte et que les bulles restent ouvertes.
  const markers = new Map(); // id -> { marker, el, popup }
  const makeMarker = ({ lat, lng, cls, label }) => {
    const el = document.createElement('div');
    const popup = new ml.Popup({ offset: 14, closeButton: false });
    const marker = new ml.Marker({ element: el }).setLngLat([lng, lat]).setPopup(popup).addTo(map);
    const entry = { marker, el, popup };
    updateMarker(entry, { lat, lng, cls, label });
    return entry;
  };
  const updateMarker = (entry, { lat, lng, cls, label }) => {
    entry.marker.setLngLat([lng, lat]);
    // On garde les classes ajoutées par MapLibre (maplibregl-marker…)
    entry.el.classList.remove('me', 'alert', 'helper', 'idle');
    entry.el.classList.add('marker', cls);
    entry.el.title = label ?? '';
    entry.popup.setText(label ?? '');
  };

  let me = null;

  return {
    raw: map,
    /** Marqueur « vous ». */
    setMe(pos) {
      if (!me) me = makeMarker({ ...pos, cls: 'me', label: 'Vous' });
      else me.marker.setLngLat([pos.lng, pos.lat]);
    },
    /** Synchronise les marqueurs (hors « vous ») et les lignes. Chaque point a un `id` stable. */
    render({ points = [], routes = [] }) {
      const seen = new Set();
      for (const p of points) {
        seen.add(p.id);
        const existing = markers.get(p.id);
        if (existing) updateMarker(existing, p);
        else markers.set(p.id, makeMarker(p));
      }
      for (const [id, entry] of markers) {
        if (!seen.has(id)) { entry.marker.remove(); markers.delete(id); }
      }
      lines = {
        type: 'FeatureCollection',
        features: routes.map(({ from, to, color }) => ({
          type: 'Feature', properties: { color },
          geometry: { type: 'LineString', coordinates: [[from.lng, from.lat], [to.lng, to.lat]] },
        })),
      };
      map.getSource('routes')?.setData(lines);
    },
    /** Affiche (ou masque avec null) le cercle « je suis alerté jusqu'ici ». */
    setZone(center, meters) {
      zone = center && meters ? { type: 'FeatureCollection', features: [circle(center, meters)] } : EMPTY;
      map.getSource('zone')?.setData(zone);
    },
    /** Zone masquée par l'interface (panneau du bas, barre latérale) : la carte se centre dans la partie visible. */
    setPadding(padding) { map.setPadding(padding); },
    onClick(cb) { map.on('click', (e) => cb({ lat: e.lngLat.lat, lng: e.lngLat.lng })); },
    panTo(pos) { map.easeTo({ center: [pos.lng, pos.lat] }); },
    setView(pos, zoom) { map.jumpTo({ center: [pos.lng, pos.lat], zoom }); },
    /** Cadre la carte pour montrer tous les points. */
    fit(points, maxZoom = 16) {
      if (!points.length) return;
      const b = new ml.LngLatBounds();
      points.forEach((p) => b.extend([p.lng, p.lat]));
      map.fitBounds(b, { padding: 60, maxZoom, duration: 600 });
    },
  };
}

/** Polygone GeoJSON approximant un cercle de `meters` autour de `center`. */
function circle({ lat, lng }, meters, steps = 64) {
  const dLat = meters / 111320;
  const dLng = meters / (111320 * Math.cos((lat * Math.PI) / 180));
  const ring = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    ring.push([lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
}
