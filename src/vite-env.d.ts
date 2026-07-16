/// <reference types="vite/client" />

interface ImportMetaEnv {
  // Vue Italie : "1" pour l'inclure dans le build (démo locale via .env.local).
  // Absente en production → le code Italie est éliminé du bundle.
  readonly VITE_ITALY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
