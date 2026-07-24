// Vue plan (pop-up) — plan schématique coté de l'esquisse d'implantation,
// construit sur le gabarit APS partagé (template.ts). Livrable transmissible (PNG).

import { buildTemplate, PLACE_D } from './template';
import { carGlyph, pmrGlyph, boltGlyph } from './icons';
import { escapeHtml } from '../utils/escape';

const APS_GREEN = '#2F9E57';
const PLACE_FILL = '#3FAE68';   // vert plein (fond blanc du plan)
const BORNE_BLUE = '#3547B8';

export interface PlanData {
  nPlaces: number;
  energyArk: boolean;
  trenchM: number | null;
  siteLabel: string;
  placeW?: number;
}

const fmt = (m: number) => m.toFixed(2).replace('.', ',');

const MARK = '<g><rect x="0" y="0" width="34" height="34" rx="8" fill="#3547B8"/><polyline points="25.8,7.5 10.2,7.5 10.2,15.6 23.8,18.4 23.8,26.5 8.2,26.5" fill="none" stroke="#fff" stroke-width="4.4"/></g>';

function buildSvg(d: PlanData): string {
  const t = buildTemplate(d.nPlaces, d.energyArk, d.placeW);
  const ppm = Math.min(620 / t.len, 40);
  const rowPx = t.len * ppm;
  const pad = 50;
  const frontY = 128;
  const depthPx = t.depth * ppm;
  const chainY = frontY + depthPx + 26;   // chaîne de cotes segment par segment
  const totalY = chainY + 26;             // cote totale
  const cartTop = totalY + 28;
  const W = Math.max(pad * 2 + rowPx + 84, 660);
  const H = cartTop + 96;

  const s: string[] = [];
  s.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="'IBM Plex Sans',system-ui,sans-serif">`);
  s.push(`<defs><marker id="arr" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#39404D"/></marker>` +
    `<pattern id="ph" width="7" height="7" patternTransform="rotate(45)" patternUnits="userSpaceOnUse"><line x1="0" y1="0" x2="0" y2="7" stroke="${APS_GREEN}" stroke-width="1.8"/></pattern></defs>`);
  s.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  s.push(`<rect x="8" y="8" width="${W - 16}" height="${H - 16}" fill="none" stroke="#161B24" stroke-width="1.5"/>`);

  // ── Segments ──
  for (const seg of t.segs) {
    const x = pad + seg.x * ppm, w = seg.w * ppm;
    const cx = x + w / 2, cy = frontY + depthPx / 2;
    if (seg.kind === 'place' || seg.kind === 'pmr') {
      s.push(`<rect x="${x}" y="${frontY}" width="${w}" height="${depthPx}" fill="${PLACE_FILL}" stroke="#ffffff" stroke-width="2"/>`);
      const gs = Math.min(w, depthPx) * 0.62;
      s.push(seg.kind === 'pmr' ? pmrGlyph(cx, cy, gs, '#ffffff') : carGlyph(cx, cy, gs, '#ffffff'));
      if (seg.label && seg.kind === 'place') {
        s.push(`<text x="${x + 5}" y="${frontY + 15}" font-size="10.5" font-weight="700" fill="#ffffff">${seg.label}</text>`);
      }
    } else if (seg.kind === 'aisle') {
      s.push(`<rect x="${x}" y="${frontY}" width="${w}" height="${depthPx}" fill="#ffffff" stroke="#161B24" stroke-width="1.2"/>`);
      s.push(`<rect x="${x}" y="${frontY}" width="${w}" height="${depthPx}" fill="url(#ph)"/>`);
    } else { // ark (bloc technique / EnergyArk)
      s.push(`<rect x="${x}" y="${frontY}" width="${w}" height="${depthPx}" fill="#F2F5F9" stroke="#161B24" stroke-width="1.4"/>`);
      s.push(`<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="#161B24">EnergyArk</text>`);
      s.push(`<text x="${cx}" y="${cy + 20}" text-anchor="middle" font-size="9" fill="#6B7689">dalle 5,00 × 5,00 m</text>`);
    }
  }

  // ── Bornes ──
  t.bornes.forEach((bx, i) => {
    const x = pad + bx * ppm;
    s.push(`<rect x="${x - 8}" y="${frontY - 22}" width="16" height="16" rx="3" fill="${BORNE_BLUE}"/>`);
    s.push(boltGlyph(x, frontY - 14, 11, '#ffffff'));
    s.push(`<text x="${x}" y="${frontY - 28}" text-anchor="middle" font-size="10" font-weight="600" fill="#161B24">B${i + 1}</text>`);
  });

  // ── Cotes ──
  const dim = (x1: number, x2: number, y: number, label: string, size = 10) => {
    s.push(`<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="#39404D" stroke-width="1" marker-start="url(#arr)" marker-end="url(#arr)"/>`);
    s.push(`<line x1="${x1}" y1="${y - 5}" x2="${x1}" y2="${y + 5}" stroke="#39404D" stroke-width="1"/>`);
    s.push(`<line x1="${x2}" y1="${y - 5}" x2="${x2}" y2="${y + 5}" stroke="#39404D" stroke-width="1"/>`);
    s.push(`<text x="${(x1 + x2) / 2}" y="${y - 4}" text-anchor="middle" font-size="${size}" font-family="'IBM Plex Mono',monospace" fill="#161B24">${label}</text>`);
  };
  for (const seg of t.segs) dim(pad + seg.x * ppm, pad + (seg.x + seg.w) * ppm, chainY, fmt(seg.w), 9);
  dim(pad, pad + rowPx, totalY, `${fmt(t.len)} m`, 11);
  const cx = pad + rowPx + 26;
  s.push(`<line x1="${cx}" y1="${frontY}" x2="${cx}" y2="${frontY + depthPx}" stroke="#39404D" stroke-width="1" marker-start="url(#arr)" marker-end="url(#arr)"/>`);
  s.push(`<text x="${cx + 8}" y="${frontY + depthPx / 2 + 4}" font-size="10" font-family="'IBM Plex Mono',monospace" fill="#161B24">${fmt(PLACE_D)} m</text>`);

  // ── Tranchée ──
  if (d.trenchM != null && t.bornes.length) {
    const bx = pad + t.bornes[0] * ppm;
    s.push(`<line x1="${bx}" y1="${frontY - 34}" x2="${bx + 62}" y2="${frontY - 78}" stroke="#8F1D18" stroke-width="2" stroke-dasharray="7,5"/>`);
    s.push(`<rect x="${bx + 56}" y="${frontY - 94}" width="15" height="15" fill="none" stroke="#8F1D18" stroke-width="1.6"/>`);
    s.push(`<text x="${bx + 78}" y="${frontY - 82}" font-size="11" fill="#8F1D18">Poste le plus proche — tranchée ≈ ${Math.round(d.trenchM)} m (tracé direct)</text>`);
  }

  // ── Cartouche ──
  const nb = t.nBornes;
  s.push(`<line x1="8" y1="${cartTop}" x2="${W - 8}" y2="${cartTop}" stroke="#161B24" stroke-width="1.5"/>`);
  s.push(`<g transform="translate(${pad - 18},${cartTop + 18})">${MARK}</g>`);
  s.push(`<text x="${pad + 30}" y="${cartTop + 32}" font-size="15" font-weight="700" fill="#161B24">Esquisse d'implantation IRVE</text>`);
  s.push(`<text x="${pad + 30}" y="${cartTop + 50}" font-size="11.5" fill="#39404D">${escapeHtml(d.siteLabel)}</text>`);
  s.push(`<text x="${pad + 30}" y="${cartTop + 67}" font-size="10.5" fill="#6B7689">${d.nPlaces} places équipées (dont 1 PMR) · ${nb} borne${nb > 1 ? 's' : ''}${d.energyArk ? ' · EnergyArk 5×5 m' : ''} · ${new Date().toLocaleDateString('fr-FR')}</text>`);
  s.push(`<text x="${W - 22}" y="${cartTop + 32}" text-anchor="end" font-size="10" fill="#6B7689">SAFI · HG Capital</text>`);
  s.push(`<text x="${W - 22}" y="${cartTop + 48}" text-anchor="end" font-size="10" fill="#8F1D18">Esquisse indicative — ne vaut pas plan d'exécution</text>`);
  s.push(`<text x="${W - 22}" y="${cartTop + 64}" text-anchor="end" font-size="10" fill="#6B7689">Gabarits standards · sans géodétection ni visite</text>`);
  s.push('</svg>');
  return s.join('');
}

let lastSvg = '';

export function openPlanModal(d: PlanData): void {
  lastSvg = buildSvg(d);
  const modal = document.getElementById('plan-modal')!;
  modal.querySelector('.plan-modal__svg')!.innerHTML = lastSvg;
  modal.classList.remove('hidden');
}

function closePlanModal(): void {
  document.getElementById('plan-modal')?.classList.add('hidden');
}

// Téléchargement PNG (rendu 2× pour la netteté) — SVG autonome, sans ressource externe.
function downloadPng(): void {
  if (!lastSvg) return;
  const blob = new Blob([lastSvg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => {
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = img.width * scale;
    canvas.height = img.height * scale;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    canvas.toBlob(png => {
      if (!png) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(png);
      a.download = `esquisse_implantation_${new Date().toISOString().slice(0, 10)}.png`;
      a.click();
      URL.revokeObjectURL(a.href);
    }, 'image/png');
  };
  img.src = url;
}

export function initPlanModal(): void {
  const modal = document.getElementById('plan-modal')!;
  modal.querySelector('.plan-modal__close')!.addEventListener('click', closePlanModal);
  modal.addEventListener('click', e => { if (e.target === modal) closePlanModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closePlanModal(); });
  document.getElementById('plan-download')!.addEventListener('click', downloadPng);
}
