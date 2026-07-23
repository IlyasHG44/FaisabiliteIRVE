// Gabarit d'implantation (calqué sur la pratique APS) :
//  - 1ʳᵉ paire : place PMR 3,30 m + allée partagée 1,50 m + place 2,50 m  (= 7,30 m)
//  - paires suivantes : 2,50 m | bande technique 1,20 m | 2,50 m          (= 6,20 m)
//  - place isolée (impair) : bande 1,20 m + place 2,50 m
//  - bornes sur les allées/bandes (1 borne pour 2 places)
//  - option EnergyArk : dalle 5×5 m accolée en fin de rangée
// Profondeur de place : 5,00 m. Valeurs en mètres.

export type SegKind = 'pmr' | 'place' | 'aisle' | 'ark';

export interface Seg {
  x: number;      // abscisse de départ (m)
  w: number;      // largeur (m)
  kind: SegKind;
  label?: string;
}

export interface Template {
  segs: Seg[];
  bornes: number[]; // abscisse du centre de chaque borne (m)
  len: number;      // longueur totale de l'emprise (m)
  depth: number;    // profondeur (m)
  nBornes: number;
}

export const PLACE_D = 5.0;
export const PLACE_W = 2.8; // largeur place IRVE (base ajustable ; PMR reste 3,30 m)

export function buildTemplate(nPlaces: number, energyArk: boolean, placeW: number = PLACE_W): Template {
  const segs: Seg[] = [];
  const bornes: number[] = [];
  let x = 0;
  const push = (w: number, kind: SegKind, label?: string) => { segs.push({ x, w, kind, label }); x += w; };

  // Première paire : PMR + allée partagée 1,50 (borne dessus) + place standard
  push(3.3, 'pmr', 'PMR');
  bornes.push(x + 0.75);
  push(1.5, 'aisle');
  let placed = 1;
  let num = 2;
  if (nPlaces >= 2) { push(placeW, 'place', String(num++)); placed++; }

  // Paires suivantes : place | bande 1,20 (borne) | place — ou place isolée
  while (placed < nPlaces) {
    if (nPlaces - placed >= 2) {
      push(placeW, 'place', String(num++));
      bornes.push(x + 0.6);
      push(1.2, 'aisle');
      push(placeW, 'place', String(num++));
      placed += 2;
    } else {
      bornes.push(x + 0.6);
      push(1.2, 'aisle');
      push(placeW, 'place', String(num++));
      placed += 1;
    }
  }

  if (energyArk) push(5, 'ark', 'EnergyArk');

  return { segs, bornes, len: x, depth: PLACE_D, nBornes: bornes.length };
}
