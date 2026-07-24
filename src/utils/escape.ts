// Échappe les caractères HTML sensibles avant toute injection en innerHTML ou en
// texte SVG. À appliquer sur TOUTE donnée dynamique rendue côté client : saisie
// utilisateur et données open data tierces (adresses BAN, opérateurs concurrents…).
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
