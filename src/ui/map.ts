import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Country, Poste, Site } from '../types';
import { ITALY_ENABLED } from '../config';

let map: L.Map | null = null;
let mapCountry: Country | null = null;
let markerLayer: L.LayerGroup | null = null;
let overlayLayer: L.LayerGroup | null = null;
let legend: L.Control | null = null;

const ORTHO_URL =
  'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
  '&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM' +
  '&FORMAT=image/jpeg&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}';

// Parcellaire cadastral (IGN Géoplateforme, tuiles PNG transparentes) — contours seuls.
const CADASTRE_URL =
  'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0' +
  '&LAYER=CADASTRALPARCELS.PARCELLAIRE_EXPRESS&STYLE=normal&TILEMATRIXSET=PM' +
  '&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}';

// Zonage réglementaire PPR inondation (BRGM/Géorisques, WMS) — le "dégradé" rouge/bleu.
const GEORISQUES_WMS = 'https://mapsref.brgm.fr/wxs/georisques/risques';

function cadastreLayer(): L.TileLayer {
  return L.tileLayer(CADASTRE_URL, {
    maxZoom: 19, opacity: 0.7, attribution: '© IGN — Parcellaire Express', crossOrigin: true,
  });
}

function inondationLayer(): L.TileLayer.WMS {
  return L.tileLayer.wms(GEORISQUES_WMS, {
    layers: 'PPRN_ZONE_INOND', format: 'image/png', transparent: true, version: '1.3.0',
    opacity: 0.55, attribution: '© Géorisques / BRGM',
  });
}

// Cartografia catastale italienne (Agenzia delle Entrate, WMS INSPIRE).
const CATASTO_IT_WMS = 'https://wms.cartografia.agenziaentrate.gov.it/inspire/wms/ows01.php';

function catastoItLayer(): L.TileLayer.WMS {
  return L.tileLayer.wms(CATASTO_IT_WMS, {
    layers: 'Cartografia_Catastale', format: 'image/png', transparent: true, version: '1.3.0',
    opacity: 0.75, attribution: '© Agenzia delle Entrate',
  });
}

function initMap(country: Country): L.Map {
  const m = L.map('map', { scrollWheelZoom: false });

  const plan = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '© OpenStreetMap', crossOrigin: true,
  });

  // L'ortho IGN ne couvre que la France : en Italie on part sur le plan OSM.
  if (ITALY_ENABLED && country === 'it') {
    plan.addTo(m);
    L.control.layers({ 'Plan': plan }, { 'Cadastre (catasto)': catastoItLayer() }, { collapsed: true }).addTo(m);
    return m;
  }

  const satellite = L.tileLayer(ORTHO_URL, {
    maxZoom: 19, attribution: '© IGN / Géoplateforme', crossOrigin: true,
  });
  satellite.addTo(m); // satellite par défaut (effet "vue du ciel")
  L.control.layers(
    { 'Satellite (IGN)': satellite, 'Plan': plan },
    { 'Parcelles cadastrales': cadastreLayer(), 'Zonage inondation (PPRi)': inondationLayer() },
    { collapsed: true },
  ).addTo(m);
  return m;
}

export function renderMap(site: Site, postes: Poste[], country: Country = 'fr'): void {
  // Changement de pays → les fonds de carte diffèrent, on reconstruit la carte.
  if (map && mapCountry !== country) { map.remove(); map = null; legend = null; }
  if (!map) { map = initMap(country); mapCountry = country; }
  if (markerLayer) map.removeLayer(markerLayer);
  if (overlayLayer) { map.removeLayer(overlayLayer); overlayLayer = null; }
  markerLayer = L.layerGroup().addTo(map);

  L.circleMarker([site.lat, site.lon], {
    radius: 9, color: '#ffffff', fillColor: '#1f8a4c', fillOpacity: 1, weight: 3,
  }).bindPopup(`<b>Site candidat</b><br>${site.label}`).addTo(markerLayer);

  postes.slice(0, 8).forEach((p, i) => {
    L.circleMarker([p.lat, p.lon], {
      radius: 7, color: '#ffffff', fillColor: '#e7b53c', fillOpacity: 0.95, weight: 2,
    })
      .bindTooltip(`P${i + 1}`, { permanent: true, direction: 'top', offset: [0, -6], className: 'poste-tip' })
      .bindPopup(`Poste P${i + 1} · ${Math.round(p.dist)} m`)
      .addTo(markerLayer!);
  });

  // Vue déterministe : on recalcule la taille du conteneur AVANT de fixer la vue,
  // puis on la ré-assert après stabilisation du layout. Sans ça, une course entre
  // setView et le redimensionnement du conteneur provoquait un dézoom intermittent.
  const applyView = () => {
    map!.invalidateSize();
    map!.setView([site.lat, site.lon], 18, { animate: false });
  };
  applyView();
  setTimeout(applyView, 200);
}

export interface MapOverlays {
  er: GeoJSON.Feature[]; // emplacements réservés
  zone: GeoJSON.Feature | null; // zone PLU
  ppr: GeoJSON.Feature[]; // PPR (PM1)
}

function addGeo(features: GeoJSON.Feature[], style: L.PathOptions, popup: string): void {
  if (!features.length || !overlayLayer) return;
  L.geoJSON({ type: 'FeatureCollection', features } as GeoJSON.FeatureCollection, {
    style: () => style,
    onEachFeature: (_f, lyr) => lyr.bindPopup(popup),
  }).addTo(overlayLayer);
}

// Contraintes superposées sur la carte (par-dessus le satellite).
export function renderOverlays(o: MapOverlays): void {
  if (!map) return;
  if (overlayLayer) map.removeLayer(overlayLayer);
  overlayLayer = L.layerGroup().addTo(map);

  if (o.zone) {
    addGeo([o.zone], { color: '#1f8a4c', weight: 2, fillColor: '#1f8a4c', fillOpacity: 0.06 }, 'Zone PLU');
  }
  addGeo(o.ppr, { color: '#2f6fb0', weight: 2, fillColor: '#2f6fb0', fillOpacity: 0.18, dashArray: '4,3' }, 'PPR — plan de prévention des risques');
  addGeo(o.er, { color: '#b3402a', weight: 2, fillColor: '#b3402a', fillOpacity: 0.28, dashArray: '5,4' }, 'Emplacement réservé — ne pas y implanter d\'ouvrage pérenne');

  renderLegend(o);
  // On NE recadre PAS sur les contraintes (la zone PLU peut être immense) :
  // la vue reste centrée sur le site, au zoom rapproché défini par renderMap.
}

function renderLegend(o: MapOverlays): void {
  if (!map) return;
  if (legend) map.removeControl(legend);
  const rows: string[] = ['<span><i style="background:#1f8a4c"></i>Site</span>'];
  if (o.zone) rows.push('<span><i style="border:2px solid #1f8a4c;background:transparent"></i>Zone PLU</span>');
  if (o.ppr.length) rows.push('<span><i style="background:#2f6fb0"></i>PPR inondation</span>');
  if (o.er.length) rows.push('<span><i style="background:#b3402a"></i>Emplacement réservé</span>');

  legend = new L.Control({ position: 'bottomright' });
  legend.onAdd = () => {
    const div = L.DomUtil.create('div', 'map-legend');
    div.innerHTML = rows.join('');
    return div;
  };
  legend.addTo(map);
}
