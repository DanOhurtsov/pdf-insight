/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Public base URL of the API proxy, e.g. https://pdf-insight-api.<account>.workers.dev */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
