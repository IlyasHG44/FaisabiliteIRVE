import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Country, Poste, Site } from '../types';
import type { Station } from '../api/client';
import { ITALY_ENABLED } from '../config';
import { escapeHtml } from '../utils/escape';

// Icônes du design system SAFI (stroke currentColor → coloré via CSS .map-pin).
const POSTE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7.5 12 4l8 3.5"></path><rect x="4.5" y="7.5" width="15" height="12.5" rx="1"></rect><path d="M12 7.5V20"></path><path d="M8.75 10.5l-1.5 2.75h2.25L8 16"></path><path d="M14.75 11h2.5M14.75 13.5h2.5"></path></svg>';
const BORNE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="3" width="10" height="18" rx="2"></rect><rect x="9.5" y="6" width="5" height="3.5" rx=".75"></rect><path d="M12.9 12l-1.9 3.4h2.4l-1.9 3.4"></path><path d="M5 21h14"></path></svg>';

function pinIcon(svg: string, cls: string): L.DivIcon {
  return L.divIcon({ className: '', html: `<span class="map-pin ${cls}">${svg}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] });
}

const EXPAND_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M16 21h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>';
const COLLAPSE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/></svg>';

// Bouton "agrandir/réduire" : bascule la carte en plein écran (overlay).
function addExpandControl(m: L.Map): void {
  const ctrl = new L.Control({ position: 'topright' });
  ctrl.onAdd = () => {
    const b = L.DomUtil.create('button', 'map-expand-btn');
    b.type = 'button';
    b.title = 'Agrandir la carte';
    b.innerHTML = EXPAND_SVG;
    L.DomEvent.disableClickPropagation(b);
    b.addEventListener('click', () => {
      const card = document.getElementById('map')?.closest('.safi-card');
      const on = card?.classList.toggle('map-expanded');
      b.innerHTML = on ? COLLAPSE_SVG : EXPAND_SVG;
      b.title = on ? 'Réduire la carte' : 'Agrandir la carte';
      setTimeout(() => m.invalidateSize(), 60);
    });
    return b;
  };
  ctrl.addTo(m);
}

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
    maxNativeZoom: 19, maxZoom: 22, opacity: 0.7, attribution: '© IGN — Parcellaire Express', crossOrigin: true,
  });
}

function inondationLayer(): L.TileLayer.WMS {
  return L.tileLayer.wms(GEORISQUES_WMS, {
    layers: 'PPRN_ZONE_INOND', format: 'image/png', transparent: true, version: '1.3.0',
    opacity: 0.55, attribution: '© Géorisques / BRGM',
  });
}

// Aléa inondation (intensité — Directive Inondation) : aide à juger le besoin de
// surélévation. Couche d'affichage seule (non interrogeable côté service).
function aleaInondationLayer(): L.TileLayer.WMS {
  return L.tileLayer.wms(GEORISQUES_WMS, {
    layers: 'DI_COVADIS_ALEA_SYNT', format: 'image/png', transparent: true, version: '1.3.0',
    opacity: 0.5, attribution: '© Géorisques / BRGM',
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
  // maxZoom 22 avec sur-zoom des tuiles (natif 19) : indispensable pour composer
  // une implantation à l'échelle d'une place de parking.
  const m = L.map('map', { scrollWheelZoom: false, maxZoom: 22 });
  addExpandControl(m);

  const plan = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxNativeZoom: 19, maxZoom: 22, attribution: '© OpenStreetMap', crossOrigin: true,
  });

  // L'ortho IGN ne couvre que la France : en Italie on part sur le plan OSM.
  if (ITALY_ENABLED && country === 'it') {
    plan.addTo(m);
    L.control.layers({ 'Plan': plan }, { 'Cadastre (catasto)': catastoItLayer() }, { collapsed: true }).addTo(m);
    return m;
  }

  const satellite = L.tileLayer(ORTHO_URL, {
    maxNativeZoom: 19, maxZoom: 22, attribution: '© IGN / Géoplateforme', crossOrigin: true,
  });
  satellite.addTo(m); // satellite par défaut (effet "vue du ciel")
  L.control.layers(
    { 'Satellite (IGN)': satellite, 'Plan': plan },
    { 'Parcelles cadastrales': cadastreLayer(), 'Zonage inondation (PPRi)': inondationLayer(), 'Aléa inondation (intensité)': aleaInondationLayer() },
    { collapsed: true },
  ).addTo(m);
  return m;
}

// Accès à l'instance Leaflet pour les modules qui dessinent dessus (esquisse d'implantation).
export function getMap(): L.Map | null { return map; }

// Fonds de carte pour le compositeur : mêmes sources que la carte principale,
// instances neuves (Leaflet ne partage pas les couches entre cartes).
export function composerLayers(): { satellite: L.TileLayer; plan: L.TileLayer; cadastre: L.TileLayer } {
  return {
    satellite: L.tileLayer(ORTHO_URL, { maxNativeZoom: 19, maxZoom: 22, attribution: '© IGN / Géoplateforme', crossOrigin: true }),
    plan: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxNativeZoom: 19, maxZoom: 22, attribution: '© OpenStreetMap', crossOrigin: true }),
    cadastre: cadastreLayer(),
  };
}

export function renderMap(site: Site, postes: Poste[], country: Country = 'fr'): void {
  // Changement de pays → les fonds de carte diffèrent, on reconstruit la carte.
  if (map && mapCountry !== country) { map.remove(); map = null; legend = null; }
  if (!map) { map = initMap(country); mapCountry = country; }
  if (markerLayer) map.removeLayer(markerLayer);
  if (overlayLayer) { map.removeLayer(overlayLayer); overlayLayer = null; }
  markerLayer = L.layerGroup().addTo(map);

  L.circleMarker([site.lat, site.lon], {
    radius: 9, color: '#ffffff', fillColor: '#3547B8', fillOpacity: 1, weight: 3,
  }).bindPopup(`<b>Site candidat</b><br>${escapeHtml(site.label)}`).addTo(markerLayer);

  // Les 3 postes électriques les plus proches (icône poste + numéro).
  postes.slice(0, 3).forEach((p, i) => {
    L.marker([p.lat, p.lon], { icon: pinIcon(POSTE_SVG, 'map-pin--poste') })
      .bindTooltip(`P${i + 1}`, { permanent: true, direction: 'top', offset: [0, -16], className: 'poste-tip' })
      .bindPopup(`Poste ${i + 1} · ${Math.round(p.dist)} m`)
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

// Concurrents (bornes de recharge à proximité) — ajoutés à la couche existante.
export function addCompetitorMarkers(stations: Station[]): void {
  if (!markerLayer) return;
  stations.forEach(s => {
    L.marker([s.lat, s.lon], { icon: pinIcon(BORNE_SVG, 'map-pin--borne') })
      .bindTooltip(`${escapeHtml(s.operator ?? 'Station')} · ${Math.round(s.dist)} m`, { direction: 'top', offset: [0, -16] })
      .addTo(markerLayer!);
  });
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
  addGeo(o.ppr, { color: '#008000', weight: 2, fillColor: '#2f6fb0', fillOpacity: 0.18, dashArray: '4,3' }, 'Emplacement');
  addGeo(o.er, { color: '#b3402a', weight: 2, fillColor: '#b3402a', fillOpacity: 0.28, dashArray: '5,4' }, 'Emplacement réservé — ne pas y implanter d\'ouvrage pérenne');

  renderLegend(o);
  // On NE recadre PAS sur les contraintes (la zone PLU peut être immense) :
  // la vue reste centrée sur le site, au zoom rapproché défini par renderMap.
}

function renderLegend(o: MapOverlays): void {
  if (!map) return;
  if (legend) map.removeControl(legend);
  const rows: string[] = [
    '<span><i style="background:#3547B8"></i>Site</span>',
    '<span><i style="background:#3547B8"></i>Poste électrique</span>',
    '<span><i style="background:#C77A0F"></i>Borne (concurrent)</span>',
  ];
  if (o.zone) rows.push('<span><i style="border:2px solid #2f8f4f;background:transparent"></i>Zone PLU</span>');
  if (o.ppr.length) rows.push('<span><i style="background:#256C8A"></i>PPR inondation</span>');
  if (o.er.length) rows.push('<span><i style="background:#B3251E"></i>Emplacement réservé</span>');

  legend = new L.Control({ position: 'bottomright' });
  legend.onAdd = () => {
    const div = L.DomUtil.create('div', 'map-legend');
    div.innerHTML =
      `<button type="button" class="map-legend-head">Légende<span class="map-legend-chev" aria-hidden="true">▾</span></button>` +
      `<div class="map-legend-rows">${rows.join('')}</div>`;
    L.DomEvent.disableClickPropagation(div);
    div.querySelector('.map-legend-head')?.addEventListener('click', () => div.classList.toggle('is-collapsed'));
    return div;
  };
  legend.addTo(map);
}
