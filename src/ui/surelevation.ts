import type { Site } from '../types';

// Module surélévation (PPRi) — logique validée avec Basile / DMZ :
//   surélévation minimale ≈ cote de référence (lue au PPRi) − altitude du site (IGN).
// L'altitude est récupérée automatiquement ; la cote de référence reste une saisie
// manuelle (elle est gravée dans la carte réglementaire, non extractible de façon fiable).

// Lien profond vers le rapport Géorisques du point exact (PPRi, zonage, documents).
function georisquesLink(site: Site): string {
  const base = 'https://www.georisques.gouv.fr/mes-risques/connaitre-les-risques-pres-de-chez-moi/rapport2';
  if (!site.citycode) return 'https://www.georisques.gouv.fr/risques/inondations';
  const p = new URLSearchParams({
    typeForm: 'adresse',
    codeInsee: site.citycode,
    lon: String(site.lon),
    lat: String(site.lat),
    adresse: site.label,
  });
  return `${base}?${p.toString()}`;
}

// Géoportail de l'Urbanisme : centre la carte sur le point ; le PPRi y figure en
// servitude (PM1) avec règlement + cartes des cotes téléchargeables.
function gpuLink(site: Site): string {
  return `https://www.geoportail-urbanisme.gouv.fr/map/#tile=1&lon=${site.lon}&lat=${site.lat}&zoom=16`;
}

function renderResult(el: HTMLElement, alt: number | null, cote: number | null): void {
  if (alt === null) {
    el.innerHTML = '<span class="sur-muted">Altitude du site indisponible à ce point (hors couverture des données altimétriques).</span>';
    return;
  }
  if (cote === null || Number.isNaN(cote)) {
    el.innerHTML = `<span class="sur-muted">Altitude du site : <b>${alt.toFixed(2)} m NGF</b>. Saisis la cote de référence pour estimer la surélévation.</span>`;
    return;
  }
  const delta = cote - alt;
  if (delta <= 0) {
    el.innerHTML = `Site à <b>${alt.toFixed(2)} m NGF</b>, au-dessus de la cote de référence (${cote.toFixed(2)} m) → <b>pas de surélévation</b> a priori requise. À confirmer au règlement.`;
    return;
  }
  el.innerHTML = `Surélévation minimale estimée : <b class="sur-val">≈ ${delta.toFixed(2)} m</b> <span class="sur-muted">(${cote.toFixed(2)} − ${alt.toFixed(2)} m NGF)</span>`;
}

// Altitude du site (toujours affichée, dans la carte) — valeur fournie par le backend.
export function renderSiteAltitude(el: HTMLElement, altitude: number | null): void {
  el.innerHTML = `<span class="map-meta-k">Altitude du site</span><span class="map-meta-v">${altitude === null ? 'indisponible' : `${altitude.toFixed(1)} m NGF`}</span>`;
}

export function renderSurelevation(el: HTMLElement, site: Site, altitude: number | null): void {
  const link = georisquesLink(site);
  const gpu = gpuLink(site);
  el.innerHTML = `
    <details class="theme" open>
      <summary class="theme-head">
        <span class="safi-badge safi-badge--compte safi-badge--glyph-only"><span class="safi-badge__glyph" aria-hidden="true">●</span></span>
        <span class="theme-title">Estimation de surélévation (PPRi)</span>
        <span class="theme-meta">PPRi</span>
        <span class="theme-chev" aria-hidden="true">▾</span>
      </summary>
      <div class="sur-inner">
        <p class="sur-lead">
          Site en zone PPR inondation. Ouvre le PPRi
          (<a href="${link}" target="_blank" rel="noopener">rapport Géorisques ↗</a> ·
          <a href="${gpu}" target="_blank" rel="noopener">documents PPRi (GPU) ↗</a>),
          relève la <b>cote de référence</b>, puis saisis-la ci-dessous.
        </p>
        <details class="sur-help">
          <summary>Où trouver la cote de référence ?</summary>
          <ul>
            <li>Sur la <b>carte des cotes / PHEC</b> du PPRi (souvent en isocotes) : lis la valeur en <b>m NGF</b> au droit du site.</li>
            <li>Le <b>règlement écrit</b> dit quelle cote appliquer (ex. <i>PHEC + revanche de 20 cm</i>).</li>
            <li>Si seule une <b>hauteur d'eau</b> est donnée : <b>cote ≈ altitude du terrain + hauteur d'eau</b>.</li>
          </ul>
        </details>
        <div class="sur-row">
          <label class="sur-field">
            Altitude du site
            <span class="sur-auto" data-sur="alt">calcul…</span>
          </label>
          <label class="sur-field">
            Cote de référence (m NGF)
            <input type="number" step="0.01" inputmode="decimal" class="sur-input" data-sur="cote" placeholder="ex. 64.50" />
          </label>
        </div>
        <div class="sur-out" data-sur="out"></div>
        <p class="sur-note">
          Valeur indicative (altitude open data, précision ~0,2–0,5 m). La marge réglementaire
          éventuelle (revanche au-dessus des PHE) reste à vérifier dans le règlement du PPRi.
        </p>
      </div>
    </details>`;

  const altEl = el.querySelector<HTMLElement>('[data-sur="alt"]')!;
  const coteEl = el.querySelector<HTMLInputElement>('[data-sur="cote"]')!;
  const outEl = el.querySelector<HTMLElement>('[data-sur="out"]')!;

  altEl.textContent = altitude === null ? 'indisponible' : `${altitude.toFixed(2)} m NGF`;
  const refresh = () => {
    const raw = coteEl.value.trim();
    renderResult(outEl, altitude, raw === '' ? null : parseFloat(raw.replace(',', '.')));
  };
  coteEl.addEventListener('input', refresh);
  refresh();
}
