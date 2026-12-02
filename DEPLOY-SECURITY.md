# Sécurité de déploiement — SAFI

## 1. Architecture (protection du savoir-faire)

```
Navigateur ── GET /api/diagnostic?q=…  ──►  Netlify Function (serveur)
                                             ├─ géocodage + orchestration des sources
                                             ├─ moteur de règles (seuils, overrides)
                                             └─ renvoie UNIQUEMENT les résultats qualifiés
```

- **Côté client** : UI, carte (tuiles), compositeur d'implantation. Aucun endpoint
  métier, aucun seuil, aucune règle. Vérifié par grep du bundle `dist/` et par la
  trace réseau (un seul appel `/api/diagnostic`).
- **Côté serveur** (`netlify/functions/`) : `diagnostic.mjs` (orchestration + règles),
  `suggest.mjs` (autocomplétion), `lib/` (connecteurs + `rules.mjs` + `capareseau-data.mjs`,
  capacités d'accueil en injection des postes sources, rafraîchies par
  `node scripts/refresh-capareseau.mjs`).
  **Ces fichiers ne sont jamais servis au client.**
- Restent visibles côté client (assumé, non sensible) : tuiles de fond de carte
  (IGN/OSM), couches d'affichage WMS (cadastre, zonage inondation), lien public
  vers le rapport Géorisques du site (lien utilisateur).

## 2. Garde-fous backend

| Mesure | Détail |
|---|---|
| Rate-limit | 20 req/min/IP (best effort, mémoire d'instance) → 429 |
| Cache | 5 min par requête (lisse la charge amont, accélère les répétitions) |
| Timeout par source | 8 s (`lib/http.mjs`) — sources parallèles, un échec n'efface pas le reste (`sourcesKo`) |
| Validation d'entrée | `q` requis, tronqué à 200 caractères |

## 3. Durcissement statique

| Mesure | Où |
|---|---|
| Pas de sourcemap, minification | `vite.config.ts` |
| En-têtes sécurité (Netlify) | `public/_headers` |
| En-têtes sécurité (Azure SWA, si migration) | `public/staticwebapp.config.json` |
| Aucun secret | Toutes les sources amont sont des open data sans clé |

## 4. Vérification locale

`node scripts/dev-server.mjs` → sert `dist/` + monte les fonctions sur
`http://localhost:5510/api/*` (même routage que `netlify.toml`).

## 5. À ne jamais publier
- Le code source (repo privé) — Netlify ne sert que `dist/` + exécute les fonctions.
- `docs/regles-verdict.md` et `netlify/functions/lib/rules.mjs` : le cœur métier.
- `netlify/functions/lib/enedis-zones-data.mjs` : zones de la carte Enedis des zones en contrainte
  (Licence Ouverte, source « Enedis » + date affichées). Mise à jour : télécharger `capca.json`
  depuis la carte dans un navigateur, puis `node scripts/convert-enedis-zones.mjs`
  (le site bloque les robots : ne pas automatiser le téléchargement).
- `netlify/functions/lib/capareseau-data.mjs` : jeu de données servi uniquement via la fonction
  (source Capareseau/RTE, réutilisation permise avec mention de la source — mention affichée).
