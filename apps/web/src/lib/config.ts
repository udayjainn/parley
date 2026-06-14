// The API origin. In dev, Vite serves the app on :5173 and the server runs
// on :4000. In production builds this comes from VITE_API_URL.
export const API_URL: string = import.meta.env.VITE_API_URL ?? 'http://localhost:4000';

// Browser-only mode: no backend server at all. The REST client and the socket
// are replaced by an in-browser implementation backed by localStorage (see
// lib/local/*), so the app deploys as a pure static site (e.g. Vercel).
// Default ON. Set VITE_LOCAL_MODE=false to talk to a real backend at API_URL.
export const LOCAL_MODE: boolean =
  (import.meta.env.VITE_LOCAL_MODE ?? 'true').toString() !== 'false';
