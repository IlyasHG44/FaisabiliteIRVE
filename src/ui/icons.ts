// Pictogrammes design system SAFI réutilisés par le compositeur (composer.ts) et le
// plan coté (plan.ts). Rendus « marquage au sol » : trait blanc sur emplacement vert
// (charte APS), même idiome que les icônes lucide du reste de l'appli (trait, bouts
// arrondis). Chaque fonction retourne un fragment SVG centré sur (cx, cy).

// Voiture (vue de profil) — emplacement véhicule.
export function carGlyph(cx: number, cy: number, size: number, color: string): string {
  const s = size / 24;
  return `<g transform="translate(${cx - size / 2},${cy - size / 2}) scale(${s})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/>` +
    `<circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></g>`;
}

// Fauteuil PMR — emplacement accessible.
export function pmrGlyph(cx: number, cy: number, size: number, color: string): string {
  const s = size / 24;
  return `<g transform="translate(${cx - size / 2},${cy - size / 2}) scale(${s})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
    `<circle cx="10" cy="4.4" r="1.7"/>` +
    `<path d="M10 7v5h4.6"/>` +
    `<path d="M10 12l2.6 4.6"/>` +
    `<circle cx="10.4" cy="16.6" r="4.7"/>` +
    `<path d="M14.6 12l1.9 4h2.4"/></g>`;
}

// Éclair de charge — borne (blanc sur pavé bleu).
export function boltGlyph(cx: number, cy: number, size: number, color: string): string {
  return `<path d="M${cx + size * 0.16} ${cy - size * 0.5} l-${size * 0.42} ${size * 0.62} h${size * 0.32} l-${size * 0.28} ${size * 0.56}"` +
    ` fill="none" stroke="${color}" stroke-width="${size * 0.16}" stroke-linecap="round" stroke-linejoin="round"/>`;
}
