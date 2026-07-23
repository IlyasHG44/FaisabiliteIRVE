import L from 'leaflet';
import html2canvas from 'html2canvas';
import { getMap, composerLayers } from './map';
import { buildTemplate, PLACE_W } from './template';
import { openPlanModal } from './plan';
import { carGlyph, pmrGlyph, boltGlyph } from './icons';
import type { Poste } from '../types';

// Compositeur v3 : VRAIE carte Leaflet (mêmes fonds que la carte principale, sans
// légende ni marqueurs) + objets GÉO-ANCRÉS (centre lat/lng, dimensions en mètres,
// rotation) qui suivent le pan/zoom. Multi-sélection, drag groupé, rotation de
// groupe, redimensionnement, aimantation en espace métrique. Export PNG + cartouche.

const SNAP_SCALE = 2;      // sur-échantillonnage html2canvas à l'export
const SNAP_SCREEN_PX = 10; // seuil d'aimantation (px écran)
const APS_GREEN = '#2F9E57';
const PLACE_FILL = 'rgba(47,158,87,.68)'; // vert semi-opaque (l'aérien transparaît)
const BORNE_BLUE = '#3547B8';             // borne — ultramarine design system
const ENEDIS_RED = '#8F1D18';

type ObjKind = 'place' | 'pmr' | 'strip' | 'borne' | 'ark' | 'tj' | 'ligne' | 'cell';

interface Obj { id: number; kind: ObjKind; w: number; h: number; lat: number; lng: number; deg: number }

const KIND_DIMS: Record<ObjKind, [number, number]> = {
  place: [PLACE_W, 5], pmr: [3.3, 5], strip: [1.2, 5], borne: [0.8, 0.8],
  ark: [5, 5], tj: [1.5, 1.0], ligne: [10, 0.4], cell: [PLACE_W, 5],
};

let cmap: L.Map | null = null;
let objs: Obj[] = [];
let selIds = new Set<number>();
let nextId = 1;
let postes: Poste[] = [];
let siteLabel = '';
let lastGroupRot = 0;
let marquee = false; // mode sélection par zone (rectangle) au lieu du pan carte
let placeW = PLACE_W; // largeur des places/cellules créées (ajustable)

const $ = (id: string) => document.getElementById(id)!;

export function setComposerContext(nearby: Poste[], label: string): void {
  postes = nearby;
  siteLabel = label;
}

// ── Conversions plan tangent (m) ↔ lat/lng ─────────────────────────────────
function metersRef() {
  const c = cmap!.getCenter();
  const mLat = 111320, mLon = 111320 * Math.cos(c.lat * Math.PI / 180);
  return {
    toM: (lat: number, lng: number) => ({ x: (lng - c.lng) * mLon, y: -(lat - c.lat) * mLat }),
    toLL: (x: number, y: number) => ({ lat: c.lat - y / mLat, lng: c.lng + x / mLon }),
  };
}

function mPerPx(): number {
  if (!cmap) return 1;
  const h = cmap.getSize().y / 2;
  const a = cmap.containerPointToLatLng(L.point(0, h));
  const b = cmap.containerPointToLatLng(L.point(100, h));
  return a.distanceTo(b) / 100;
}

// ── Rendu SVG des objets (unités décimètres) — charte APS ──────────────────
const HATCH_DEF = `<pattern id="ghatch" width="6" height="6" patternTransform="rotate(45)" patternUnits="userSpaceOnUse"><line x1="0" y1="0" x2="0" y2="6" stroke="${APS_GREEN}" stroke-width="2"/></pattern>`;

function kindShapes(kind: ObjKind, wM: number, hM: number): string {
  const W = wM * 10, H = hM * 10;
  const cx = W / 2, cy = H / 2;
  switch (kind) {
    case 'place':
      return `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" fill="${PLACE_FILL}" stroke="#ffffff" stroke-width="1.8"/>` +
        carGlyph(cx, cy, Math.min(W, H) * 0.72, '#ffffff');
    case 'pmr':
      return `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" fill="${PLACE_FILL}" stroke="#ffffff" stroke-width="1.8"/>` +
        pmrGlyph(cx, cy, Math.min(W, H) * 0.74, '#ffffff');
    case 'cell':
      return `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" fill="rgba(255,255,255,.08)" stroke="#ffffff" stroke-width="1.6"/>`;
    case 'strip':
      return `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" fill="rgba(255,255,255,.28)" stroke="${APS_GREEN}" stroke-width="1.6"/>` +
        `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" fill="url(#ghatch)"/>`;
    case 'borne':
      return `<rect x=".8" y=".8" width="${W - 1.6}" height="${H - 1.6}" rx="1.4" fill="${BORNE_BLUE}" stroke="#ffffff" stroke-width="1.2"/>` +
        boltGlyph(cx, cy, Math.min(W, H) * 0.62, '#ffffff');
    case 'ark':
      return `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" fill="rgba(90,100,112,.50)" stroke="#39404D" stroke-width="2"/>` +
        `<rect x="4" y="4" width="${W - 8}" height="${H - 8}" fill="none" stroke="#ffffff" stroke-width=".9" stroke-dasharray="3,2"/>` +
        `<text x="${cx}" y="${cy + 3}" text-anchor="middle" font-family="'IBM Plex Sans',sans-serif" font-size="7.5" font-weight="700" fill="#ffffff" stroke="#161B24" stroke-width=".5" paint-order="stroke">EnergyArk</text>`;
    case 'tj':
      return `<rect x=".8" y=".8" width="${W - 1.6}" height="${H - 1.6}" rx="1" fill="rgba(214,171,32,.55)" stroke="#7A4E00" stroke-width="1.6"/>` +
        `<text x="${cx}" y="${cy + 2.8}" text-anchor="middle" font-family="'IBM Plex Sans',sans-serif" font-size="6.5" font-weight="700" fill="#161B24" stroke="#ffffff" stroke-width=".4" paint-order="stroke">TJ</text>`;
    case 'ligne':
      return `<line x1="1.5" y1="${cy}" x2="${W - 1.5}" y2="${cy}" stroke="${ENEDIS_RED}" stroke-width="2.6" stroke-dasharray="7,5" stroke-linecap="round"/>` +
        `<rect x="0" y="${cy - 2}" width="4" height="4" fill="${ENEDIS_RED}"/>` +
        `<rect x="${W - 4}" y="${cy - 2}" width="4" height="4" fill="${ENEDIS_RED}"/>`;
  }
}

function objSvg(o: Obj): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${o.w * 10} ${o.h * 10}" width="100%" height="100%" preserveAspectRatio="none"><defs>${HATCH_DEF}</defs>${kindShapes(o.kind, o.w, o.h)}</svg>`;
}

// ── Rendu de la couche objets (repositionnée à chaque move/zoom) ───────────
function layerEl(): HTMLElement | null { return document.querySelector('.composer-objlayer'); }

function render(): void {
  const layer = layerEl();
  if (!layer || !cmap) return;
  const ppm = 1 / mPerPx();
  const seen = new Set<string>();
  for (const o of objs) {
    seen.add(String(o.id));
    let div = layer.querySelector<HTMLElement>(`.composer-obj[data-id="${o.id}"]`);
    if (!div) {
      div = document.createElement('div');
      div.className = 'composer-obj';
      div.dataset['id'] = String(o.id);
      div.dataset['svg'] = '';
      layer.appendChild(div);
    }
    const sig = `${o.kind}:${o.w}:${o.h}`;
    if (div.dataset['svg'] !== sig) { div.innerHTML = objSvg(o); div.dataset['svg'] = sig; }
    const p = cmap.latLngToContainerPoint([o.lat, o.lng]);
    const wpx = o.w * ppm, hpx = o.h * ppm;
    div.style.width = `${wpx}px`;
    div.style.height = `${hpx}px`;
    div.style.transform = `translate(${p.x - wpx / 2}px, ${p.y - hpx / 2}px) rotate(${o.deg}deg)`;
    div.classList.toggle('is-sel', selIds.has(o.id));
  }
  layer.querySelectorAll<HTMLElement>('.composer-obj').forEach(d => {
    if (!seen.has(d.dataset['id']!)) d.remove();
  });
}

function selectedObjs(): Obj[] { return objs.filter(o => selIds.has(o.id)); }

function syncSelUi(): void {
  const sel = selectedObjs();
  const single = sel.length === 1 ? sel[0] : null;
  const rot = $('composer-rot') as HTMLInputElement;
  rot.disabled = sel.length === 0;
  rot.value = String(single ? Math.round(single.deg) : 0);
  lastGroupRot = single ? Math.round(single.deg) : 0;
  ($('composer-dup') as HTMLButtonElement).disabled = !sel.length;
  ($('composer-del') as HTMLButtonElement).disabled = !sel.length;
  ($('composer-electrify') as HTMLButtonElement).disabled = !sel.some(o => o.kind === 'cell');

  const sizeWrap = $('composer-size-wrap');
  const hWrap = $('composer-h-wrap');
  if (single) {
    sizeWrap.classList.remove('hidden');
    ($('composer-w') as HTMLInputElement).value = String(single.w);
    if (single.kind === 'ligne') {
      hWrap.classList.add('hidden');
      $('composer-w-label').textContent = 'Longueur';
    } else {
      hWrap.classList.remove('hidden');
      ($('composer-h') as HTMLInputElement).value = String(single.h);
      $('composer-w-label').textContent = 'L';
    }
  } else {
    sizeWrap.classList.add('hidden');
  }
}

// ── Aimantation en espace métrique ─────────────────────────────────────────
function trySnap(a: Obj): { dLat: number; dLng: number; deg: number } {
  if (!cmap || a.kind === 'ligne') return { dLat: 0, dLng: 0, deg: a.deg };
  const th = SNAP_SCREEN_PX * mPerPx(); // seuil en mètres, constant à l'écran
  const { toM, toLL } = metersRef();
  const norm = (d: number) => ((d % 360) + 360) % 360;
  const a0 = toM(a.lat, a.lng);
  let best: { axes: number; dist: number; x: number; y: number; deg: number } | null = null;
  for (const b of objs) {
    if (b.id === a.id || selIds.has(b.id) || b.kind === 'ligne') continue;
    const dd = Math.abs(norm(a.deg) - norm(b.deg));
    if (Math.min(dd, 360 - dd) > 4) continue;
    const bm = toM(b.lat, b.lng);
    const rad = -b.deg * Math.PI / 180;
    const dx0 = a0.x - bm.x, dy0 = a0.y - bm.y;
    let lx = dx0 * Math.cos(rad) - dy0 * Math.sin(rad);
    let ly = dx0 * Math.sin(rad) + dy0 * Math.cos(rad);
    const halfW = (a.w + b.w) / 2, halfH = (a.h + b.h) / 2;
    let corr = 0, axes = 0;
    const bestX = [-halfW, 0, halfW].reduce((p, c) => Math.abs(lx - c) < Math.abs(lx - p) ? c : p);
    if (Math.abs(lx - bestX) < th) { corr += Math.abs(lx - bestX); lx = bestX; axes++; }
    const bestY = [-halfH, 0, halfH].reduce((p, c) => Math.abs(ly - c) < Math.abs(ly - p) ? c : p);
    if (Math.abs(ly - bestY) < th) { corr += Math.abs(ly - bestY); ly = bestY; axes++; }
    if (!axes) continue;
    const irad = b.deg * Math.PI / 180;
    const nx = bm.x + lx * Math.cos(irad) - ly * Math.sin(irad);
    const ny = bm.y + lx * Math.sin(irad) + ly * Math.cos(irad);
    if (!best || axes > best.axes || (axes === best.axes && corr < best.dist)) {
      best = { axes, dist: corr, x: nx, y: ny, deg: b.deg };
    }
  }
  if (!best) return { dLat: 0, dLng: 0, deg: a.deg };
  const ll = toLL(best.x, best.y);
  const res = { dLat: ll.lat - a.lat, dLng: ll.lng - a.lng, deg: best.deg };
  a.lat = ll.lat; a.lng = ll.lng; a.deg = best.deg;
  return res;
}

// ── Ajout d'objets ─────────────────────────────────────────────────────────
function addObj(kind: ObjKind, lat?: number, lng?: number, deg = 0, w?: number, h?: number): Obj {
  const [dw, dh] = KIND_DIMS[kind];
  const defW = (kind === 'place' || kind === 'cell') ? placeW : dw; // base ajustable
  const c = cmap ? cmap.getCenter() : { lat: 0, lng: 0 };
  const o: Obj = { id: nextId++, kind, w: w ?? defW, h: h ?? dh, lat: lat ?? c.lat, lng: lng ?? c.lng, deg };
  objs.push(o);
  selIds = new Set([o.id]);
  return o;
}

// Rangée type au centre de la vue
function spawnPreset(n: number, ark: boolean): void {
  if (!cmap) return;
  const tpl = buildTemplate(n, ark, placeW);
  const { toLL } = metersRef();
  for (const seg of tpl.segs) {
    const kind: ObjKind = seg.kind === 'aisle' ? 'strip' : seg.kind as ObjKind;
    const c = toLL(seg.x + seg.w / 2 - tpl.len / 2, 0);
    addObj(kind, c.lat, c.lng, 0, seg.w, tpl.depth);
  }
  for (const bx of tpl.bornes) {
    const c = toLL(bx - tpl.len / 2, -tpl.depth / 2 + 0.55);
    addObj('borne', c.lat, c.lng, 0);
  }
  selIds.clear();
}

// Quadrillage de places nues (repérage du parking existant) : N rangées × M colonnes,
// chaque cellule = un objet indépendant (sélectionnable, supprimable, aimanté). On
// supprime les cellules à électrifier et on y aimante des places/bornes.
function spawnGrid(rows: number, cols: number, aisle = 0): void {
  if (!cmap) return;
  const cw = placeW, ch = KIND_DIMS.cell[1];
  const { toLL } = metersRef();
  const gap = rows > 1 ? Math.max(0, aisle) : 0; // allée centrale entre les deux moitiés
  const mid = Math.floor(rows / 2);
  const totalW = cols * cw, totalH = rows * ch + gap;
  const created: Obj[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = -totalW / 2 + cw / 2 + c * cw;
      const y = -totalH / 2 + ch / 2 + r * ch + (r >= mid ? gap : 0);
      const ll = toLL(x, y);
      created.push(addObj('cell', ll.lat, ll.lng, 0, cw, ch));
    }
  }
  // Grille sélectionnée en bloc : positionnable/rotatable d'un coup avant édition.
  selIds = new Set(created.map(o => o.id));
}

// ── Ouverture ──────────────────────────────────────────────────────────────
export function openComposer(n: number, ark: boolean): void {
  const main = getMap();
  if (!main) return;

  const modal = $('composer-modal');
  modal.classList.remove('hidden');
  const stageWrap = modal.querySelector<HTMLElement>('.composer-stage')!;
  stageWrap.innerHTML = `
    <div class="composer-viewport">
      <div id="cmap"></div>
      <div class="composer-objlayer"></div>
    </div>`;

  if (cmap) { cmap.remove(); cmap = null; }
  objs = [];
  selIds.clear();

  // Même source que la carte principale, sans légende ni marqueurs.
  const { satellite, plan, cadastre } = composerLayers();
  cmap = L.map('cmap', { maxZoom: 22, zoomAnimation: false, attributionControl: true });
  satellite.addTo(cmap);
  L.control.layers({ 'Satellite (IGN)': satellite, 'Plan': plan }, { 'Parcelles cadastrales': cadastre }, { collapsed: true }).addTo(cmap);
  cmap.setView(main.getCenter(), main.getZoom(), { animate: false });

  // Postes de distribution proches (repères de raccordement pour le tracé Enedis → TJ)
  const POSTE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7.5 12 4l8 3.5"></path><rect x="4.5" y="7.5" width="15" height="12.5" rx="1"></rect><path d="M12 7.5V20"></path><path d="M8.75 10.5l-1.5 2.75h2.25L8 16"></path><path d="M14.75 11h2.5M14.75 13.5h2.5"></path></svg>';
  postes.slice(0, 3).forEach((p, i) => {
    L.marker([p.lat, p.lon], {
      icon: L.divIcon({ className: '', html: `<span class="map-pin map-pin--poste">${POSTE_SVG}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] }),
      interactive: false,
    })
      .bindTooltip(`P${i + 1} · ${Math.round(p.dist)} m`, { permanent: true, direction: 'top', offset: [0, -16], className: 'poste-tip' })
      .addTo(cmap!);
  });

  cmap.on('move zoomend viewreset resize', render);
  cmap.on('click', () => { selIds.clear(); render(); syncSelUi(); });
  cmap.whenReady(() => {
    setTimeout(() => {
      cmap!.invalidateSize();
      spawnPreset(n, ark);
      render();
      syncSelUi();
      updateScaleTxt();
    }, 80);
  });
  cmap.on('zoomend', updateScaleTxt);

  wireObjLayer();
  setMarquee(false); // le pan carte est actif par défaut à chaque ouverture
}

function updateScaleTxt(): void {
  $('composer-scale').textContent = `Échelle ≈ ${mPerPx().toFixed(2).replace('.', ',')} m/px`;
}

// ── Interactions objets (la carte gère elle-même pan/zoom) ─────────────────
function wireObjLayer(): void {
  const layer = layerEl();
  if (!layer) return;
  layer.addEventListener('pointerdown', e => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('.composer-obj');
    if (!target || !cmap) return;
    e.stopPropagation();
    const id = parseInt(target.dataset['id']!, 10);
    if (e.shiftKey) {
      if (selIds.has(id)) selIds.delete(id); else selIds.add(id);
    } else if (!selIds.has(id)) {
      selIds = new Set([id]);
    }
    render(); syncSelUi();

    const grabbed = objs.find(o => o.id === id);
    if (!grabbed || !selIds.has(id)) return;
    try { target.setPointerCapture(e.pointerId); } catch { /* pointeur non capturable */ }
    const moving = selectedObjs();
    const starts = new Map(moving.map(o => [o.id, { lat: o.lat, lng: o.lng }]));
    const s0 = { x: e.clientX, y: e.clientY };
    const p0 = new Map(moving.map(o => [o.id, cmap!.latLngToContainerPoint([o.lat, o.lng])]));
    const move = (ev: PointerEvent) => {
      if (!cmap) return;
      const dx = ev.clientX - s0.x, dy = ev.clientY - s0.y;
      for (const o of moving) {
        const start = p0.get(o.id)!;
        const ll = cmap.containerPointToLatLng(L.point(start.x + dx, start.y + dy));
        o.lat = ll.lat; o.lng = ll.lng;
      }
      const corr = trySnap(grabbed);
      if (moving.length > 1 && (corr.dLat || corr.dLng)) {
        for (const o of moving) {
          if (o.id !== grabbed.id) { o.lat += corr.dLat; o.lng += corr.dLng; }
        }
      }
      render();
      if (moving.length === 1) ($('composer-rot') as HTMLInputElement).value = String(Math.round(grabbed.deg));
      void starts;
    };
    const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
  });

  // Sélection par zone : glisser sur le vide (mode actif) trace un rectangle et
  // sélectionne les objets dont le centre est dedans (Maj = ajout à la sélection).
  layer.addEventListener('pointerdown', e => {
    if (!marquee || !cmap) return;
    if ((e.target as HTMLElement).closest('.composer-obj')) return; // objet → géré au-dessus
    const vp = document.querySelector<HTMLElement>('.composer-viewport');
    if (!vp) return;
    e.preventDefault();
    const r0 = vp.getBoundingClientRect();
    const sx = e.clientX - r0.left, sy = e.clientY - r0.top;
    const box = document.createElement('div');
    box.className = 'composer-marquee';
    vp.appendChild(box);
    const paint = (cx: number, cy: number) => {
      const x = Math.min(sx, cx), y = Math.min(sy, cy);
      box.style.transform = `translate(${x}px, ${y}px)`;
      box.style.width = `${Math.abs(cx - sx)}px`;
      box.style.height = `${Math.abs(cy - sy)}px`;
    };
    const move = (ev: PointerEvent) => paint(ev.clientX - r0.left, ev.clientY - r0.top);
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      box.remove();
      const cx = ev.clientX - r0.left, cy = ev.clientY - r0.top;
      const x1 = Math.min(sx, cx), y1 = Math.min(sy, cy), x2 = Math.max(sx, cx), y2 = Math.max(sy, cy);
      if (x2 - x1 < 4 && y2 - y1 < 4) { // simple clic sur le vide → désélection
        if (!ev.shiftKey) { selIds.clear(); render(); syncSelUi(); }
        return;
      }
      const hit = new Set<number>(ev.shiftKey ? [...selIds] : []);
      for (const o of objs) {
        const p = cmap!.latLngToContainerPoint([o.lat, o.lng]);
        if (p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2) hit.add(o.id);
      }
      selIds = hit;
      render(); syncSelUi();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });
}

// Bascule du mode sélection par zone : désactive le pan carte et laisse la couche
// objets capturer le glisser sur le vide.
function setMarquee(on: boolean): void {
  marquee = on;
  $('composer-marquee').classList.toggle('is-active', on);
  const layer = layerEl();
  if (layer) layer.style.pointerEvents = on ? 'auto' : 'none';
  if (cmap) { if (on) cmap.dragging.disable(); else cmap.dragging.enable(); }
}

function closeComposer(): void {
  $('composer-modal').classList.add('hidden');
  if (cmap) { cmap.remove(); cmap = null; }
}

// ── Rotation de groupe (autour du barycentre de la sélection) ──────────────
function rotateSelection(delta: number): void {
  const sel = selectedObjs();
  if (!sel.length || !cmap) return;
  if (sel.length === 1) {
    sel[0].deg += delta;
    render();
    return;
  }
  const { toM, toLL } = metersRef();
  const pts = sel.map(o => toM(o.lat, o.lng));
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const rad = delta * Math.PI / 180;
  sel.forEach((o, i) => {
    const dx = pts[i].x - cx, dy = pts[i].y - cy;
    const nx = cx + dx * Math.cos(rad) - dy * Math.sin(rad);
    const ny = cy + dx * Math.sin(rad) + dy * Math.cos(rad);
    const ll = toLL(nx, ny);
    o.lat = ll.lat; o.lng = ll.lng;
    o.deg += delta;
  });
  render();
}

// ── Métriques / tranchée ───────────────────────────────────────────────────
function centroidLatLng(): L.LatLng | null {
  if (!objs.length) return null;
  const lat = objs.reduce((s, o) => s + o.lat, 0) / objs.length;
  const lng = objs.reduce((s, o) => s + o.lng, 0) / objs.length;
  return L.latLng(lat, lng);
}

function trenchToNearestPoste(): number | null {
  if (!postes.length) return null;
  const c = centroidLatLng();
  return c ? c.distanceTo(L.latLng(postes[0].lat, postes[0].lon)) : null;
}

// Chaîne de cotes sous la rangée d'emplacements (comme un plan APS). Rendue seulement
// si les emplacements/allées partagent la même orientation (vraie « rangée »).
function groundRowCotes(scale: number): string {
  if (!cmap) return '';
  const ground = objs.filter(o => o.kind === 'place' || o.kind === 'pmr' || o.kind === 'strip');
  if (ground.length < 2) return '';
  const norm = (d: number) => ((d % 360) + 360) % 360;
  const deg0 = ground[0].deg;
  const sameAxis = ground.every(o => { const dd = Math.abs(norm(o.deg) - norm(deg0)); return Math.min(dd, 360 - dd) <= 2; });
  if (!sameAxis) return '';

  const { toM, toLL } = metersRef();
  const rad = deg0 * Math.PI / 180;
  const ax = { x: Math.cos(rad), y: Math.sin(rad) };   // axe de la rangée (m)
  const pe = { x: -Math.sin(rad), y: Math.cos(rad) };  // perpendiculaire (m), vers le « bas »
  const items = ground
    .map(o => { const m = toM(o.lat, o.lng); return { o, u: m.x * ax.x + m.y * ax.y, m }; })
    .sort((a, b) => a.u - b.u);
  const base = items[0].m, u0 = items[0].u;
  const maxDepth = Math.max(...ground.map(o => o.h));
  const off0 = maxDepth / 2 + 1.4;

  const toPx = (u: number, off: number) => {
    const ll = toLL(base.x + (u - u0) * ax.x + off * pe.x, base.y + (u - u0) * ax.y + off * pe.y);
    const p = cmap!.latLngToContainerPoint([ll.lat, ll.lng]);
    return { x: p.x * scale, y: p.y * scale };
  };
  const fmt = (m: number) => m.toFixed(2).replace('.', ',');
  const s: string[] = [`<g font-family="'IBM Plex Mono',monospace" fill="#161B24">`];
  const seg = (u1: number, u2: number, off: number, txt: string, fs: number) => {
    const a = toPx(u1, off), b = toPx(u2, off);
    s.push(`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#161B24" stroke-width="${1.1 * scale}"/>`);
    for (const u of [u1, u2]) {
      const t1 = toPx(u, off - 0.4), t2 = toPx(u, off + 0.4);
      s.push(`<line x1="${t1.x}" y1="${t1.y}" x2="${t2.x}" y2="${t2.y}" stroke="#161B24" stroke-width="${1 * scale}"/>`);
    }
    const mid = toPx((u1 + u2) / 2, off + 1.15);
    s.push(`<text x="${mid.x}" y="${mid.y}" text-anchor="middle" font-size="${fs * scale}">${txt}</text>`);
  };
  for (const it of items) seg(it.u - it.o.w / 2, it.u + it.o.w / 2, off0, fmt(it.o.w), 9);
  const start = items[0].u - items[0].o.w / 2;
  const end = items[items.length - 1].u + items[items.length - 1].o.w / 2;
  seg(start, end, off0 + 2.7, `${fmt(end - start)} m`, 10.5);
  s.push('</g>');
  return s.join('');
}

// ── Export PNG (capture de la carte du compositeur + objets + cartouche) ───
async function generatePng(): Promise<void> {
  const cmapEl = document.getElementById('cmap');
  if (!cmap || !cmapEl || !objs.length) return;

  let bg: HTMLCanvasElement;
  try {
    bg = await html2canvas(cmapEl, { useCORS: true, scale: SNAP_SCALE, logging: false });
  } catch {
    return;
  }
  const ppm = 1 / mPerPx();

  const parts: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${bg.width} ${bg.height}" width="${bg.width}" height="${bg.height}"><defs>${HATCH_DEF}</defs>`];
  for (const o of objs) {
    const p = cmap.latLngToContainerPoint([o.lat, o.lng]);
    const scale = (ppm * SNAP_SCALE) / 10;
    parts.push(`<g transform="translate(${p.x * SNAP_SCALE},${p.y * SNAP_SCALE}) rotate(${o.deg}) scale(${scale}) translate(${-o.w * 5},${-o.h * 5})">${kindShapes(o.kind, o.w, o.h)}</g>`);
  }
  parts.push(groundRowCotes(SNAP_SCALE));
  parts.push('</svg>');

  const svgBlob = new Blob([parts.join('')], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const cart = 84 * SNAP_SCALE;
    const canvas = document.createElement('canvas');
    canvas.width = bg.width;
    canvas.height = bg.height + cart;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bg, 0, 0);
    ctx.drawImage(img, 0, 0);
    URL.revokeObjectURL(svgUrl);

    const nPlaces = objs.filter(o => o.kind === 'place' || o.kind === 'pmr').length;
    const nPmr = objs.filter(o => o.kind === 'pmr').length;
    const nBornes = objs.filter(o => o.kind === 'borne').length;
    const nCells = objs.filter(o => o.kind === 'cell').length;
    const hasArk = objs.some(o => o.kind === 'ark');
    const hasTj = objs.some(o => o.kind === 'tj');
    const ligneM = objs.filter(o => o.kind === 'ligne').reduce((s, o) => s + o.w, 0);
    const trench = trenchToNearestPoste();

    const cy = bg.height;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, cy, canvas.width, cart);
    ctx.fillStyle = '#161B24';
    ctx.font = `700 ${15 * SNAP_SCALE}px 'IBM Plex Sans', sans-serif`;
    ctx.fillText('Esquisse d\'implantation IRVE', 20 * SNAP_SCALE, cy + 24 * SNAP_SCALE);
    ctx.font = `400 ${11 * SNAP_SCALE}px 'IBM Plex Sans', sans-serif`;
    ctx.fillStyle = '#39404D';
    const parts2 = [`${nPlaces} place${nPlaces > 1 ? 's' : ''}${nPmr ? ` (dont ${nPmr} PMR)` : ''}`, `${nBornes} borne${nBornes > 1 ? 's' : ''}`];
    if (nCells) parts2.push(`${nCells} place${nCells > 1 ? 's' : ''} existante${nCells > 1 ? 's' : ''}`);
    if (hasArk) parts2.push('EnergyArk');
    if (hasTj) parts2.push('Tarif Jaune');
    if (ligneM > 0) parts2.push(`liaisons ≈ ${Math.round(ligneM)} m`);
    if (trench != null) parts2.push(`poste à ≈ ${Math.round(trench)} m`);
    ctx.fillText(`${siteLabel} — ${parts2.join(' · ')}`, 20 * SNAP_SCALE, cy + 43 * SNAP_SCALE);
    ctx.fillStyle = ENEDIS_RED;
    ctx.fillText(`Esquisse indicative — ne vaut pas plan d'exécution · ${new Date().toLocaleDateString('fr-FR')} · SAFI, HG Capital`, 20 * SNAP_SCALE, cy + 62 * SNAP_SCALE);

    canvas.toBlob(png => {
      if (!png) return;
      const aEl = document.createElement('a');
      aEl.href = URL.createObjectURL(png);
      aEl.download = `implantation_${new Date().toISOString().slice(0, 10)}.png`;
      aEl.click();
      URL.revokeObjectURL(aEl.href);
    }, 'image/png');
  };
  img.src = svgUrl;
}

// ── Init ───────────────────────────────────────────────────────────────────
export function initComposer(): void {
  $('composer-modal').querySelector('.composer-close')!.addEventListener('click', closeComposer);
  document.addEventListener('keydown', e => {
    if ($('composer-modal').classList.contains('hidden')) return;
    if (e.key === 'Escape') closeComposer();
    if ((e.key === 'Delete' || e.key === 'Backspace') && selIds.size) {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
      objs = objs.filter(o => !selIds.has(o.id));
      selIds.clear();
      render(); syncSelUi();
    }
  });
  ($('composer-rot') as HTMLInputElement).addEventListener('input', e => {
    const v = parseInt((e.target as HTMLInputElement).value, 10);
    rotateSelection(v - lastGroupRot);
    lastGroupRot = v;
  });
  ($('composer-place-w') as HTMLInputElement).addEventListener('input', e => {
    const v = parseFloat((e.target as HTMLInputElement).value);
    if (!Number.isFinite(v) || v < 2 || v > 5) return;
    placeW = v;
    // ajuste aussi les places/cellules déjà sélectionnées (base rétroactive)
    let changed = false;
    for (const o of objs) if (selIds.has(o.id) && (o.kind === 'place' || o.kind === 'cell')) { o.w = v; changed = true; }
    if (changed) { render(); syncSelUi(); }
  });
  ($('composer-w') as HTMLInputElement).addEventListener('input', e => {
    const sel = selectedObjs();
    const v = parseFloat((e.target as HTMLInputElement).value);
    if (sel.length === 1 && Number.isFinite(v) && v >= 0.3 && v <= 300) { sel[0].w = v; render(); }
  });
  ($('composer-h') as HTMLInputElement).addEventListener('input', e => {
    const sel = selectedObjs();
    const v = parseFloat((e.target as HTMLInputElement).value);
    if (sel.length === 1 && Number.isFinite(v) && v >= 0.3 && v <= 50) { sel[0].h = v; render(); }
  });
  document.querySelectorAll<HTMLButtonElement>('[data-add]').forEach(btn => {
    btn.addEventListener('click', () => { addObj(btn.dataset['add'] as ObjKind); render(); syncSelUi(); });
  });
  $('composer-preset').addEventListener('click', () => {
    const n = parseInt(($('layout-n') as HTMLSelectElement).value, 10);
    const ark = ($('layout-ark') as HTMLInputElement).checked;
    spawnPreset(n, ark);
    render(); syncSelUi();
  });
  $('composer-grid').addEventListener('click', () => {
    const rows = Math.max(1, Math.min(20, parseInt(($('composer-grid-rows') as HTMLInputElement).value, 10) || 2));
    const cols = Math.max(1, Math.min(30, parseInt(($('composer-grid-cols') as HTMLInputElement).value, 10) || 8));
    const aisle = Math.max(0, Math.min(30, parseFloat(($('composer-grid-aisle') as HTMLInputElement).value) || 0));
    spawnGrid(rows, cols, aisle);
    render(); syncSelUi();
  });
  $('composer-marquee').addEventListener('click', () => setMarquee(!marquee));
  $('composer-electrify').addEventListener('click', () => {
    let changed = false;
    // Une cellule (place nue) devient une place électrique, au même emplacement.
    for (const o of objs) if (selIds.has(o.id) && o.kind === 'cell') { o.kind = 'place'; changed = true; }
    if (changed) { render(); syncSelUi(); }
  });
  $('composer-selall').addEventListener('click', () => {
    selIds = new Set(objs.map(o => o.id));
    render(); syncSelUi();
  });
  $('composer-dup').addEventListener('click', () => {
    const sel = selectedObjs();
    if (!sel.length || !cmap) return;
    const off = 20 * mPerPx(); // ~20 px à l'écran, en mètres
    const { toM, toLL } = metersRef();
    const clones = sel.map(o => {
      const m = toM(o.lat, o.lng);
      const ll = toLL(m.x + off, m.y + off);
      return { ...o, id: nextId++, lat: ll.lat, lng: ll.lng };
    });
    objs.push(...clones);
    selIds = new Set(clones.map(o => o.id));
    render(); syncSelUi();
  });
  $('composer-del').addEventListener('click', () => {
    objs = objs.filter(o => !selIds.has(o.id));
    selIds.clear();
    render(); syncSelUi();
  });
  $('composer-png').addEventListener('click', () => { void generatePng(); });
  $('composer-plan').addEventListener('click', () => {
    const n = parseInt(($('layout-n') as HTMLSelectElement).value, 10);
    const ark = ($('layout-ark') as HTMLInputElement).checked;
    openPlanModal({ nPlaces: n, energyArk: ark, trenchM: trenchToNearestPoste(), siteLabel, placeW });
  });
}
