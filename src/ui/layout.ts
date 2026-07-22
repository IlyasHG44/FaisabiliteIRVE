// Panneau « Esquisse d'implantation » : choix places + EnergyArk, puis ouverture
// du compositeur (capture carte + gabarit déplaçable). Cf. composer.ts / plan.ts.

import { openComposer, setComposerContext } from './composer';
import type { Poste } from '../types';

const $ = (id: string) => document.getElementById(id)!;

export function setLayoutContext(nearby: Poste[], label: string): void {
  setComposerContext(nearby, label);
}

export function initLayoutPanel(): void {
  $('layout-compose').addEventListener('click', () => {
    const n = parseInt(($('layout-n') as HTMLSelectElement).value, 10);
    const ark = ($('layout-ark') as HTMLInputElement).checked;
    void openComposer(n, ark);
  });
}
