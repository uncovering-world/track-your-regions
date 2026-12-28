/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL: string;
  readonly VITE_MARTIN_URL: string;
  /** The basemap a deployment chose, with its credit (ADR-0343); absent or empty for the default. */
  readonly VITE_BASEMAP_STYLE_URL?: string;
  readonly VITE_BASEMAP_ATTRIBUTION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
