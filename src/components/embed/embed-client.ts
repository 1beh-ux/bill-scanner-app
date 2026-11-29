// Embed mode helpers (docs/custom-domain.md "Embedding"), client only.

/** Ask the embedding page to scroll the frame into view (after submit, errors, page changes). */
export function postScrollTop() {
  if (typeof window !== "undefined" && window.parent !== window) window.parent.postMessage({ type: "tabornik:scrollTop" }, "*");
}

// Inside an iframe the gate cookie is blocked / partitioned: the signed gate value is kept per
// token in sessionStorage and sent as x-portal-gate (src/lib/portal-server.ts portalScope).
const gateKey = (token: string) => `tabornik-gate:${token}`;

export function storeGate(token: string, value: string) {
  try {
    sessionStorage.setItem(gateKey(token), value);
  } catch {}
}

export function gateHeaders(token: string): Record<string, string> {
  try {
    const v = sessionStorage.getItem(gateKey(token));
    return v ? { "x-portal-gate": v } : {};
  } catch {
    return {};
  }
}

/** fetch for /api/portal/<token>/…: adds the stored gate value when there is one. */
export const portalFetch = (token: string) => (url: string, init?: RequestInit) =>
  fetch(url, { ...init, headers: { ...(init?.headers as Record<string, string> | undefined), ...gateHeaders(token) } });

/** The token of a /api/portal/<token>/… or /api/public/u/<token>/… (a participant's page) URL. */
export const apiToken = (url: string) => /\/api\/(?:portal|public\/u)\/([^/?#]+)/.exec(url)?.[1] ?? "";

export const PREVIEW_API = "/api/portal-preview/";
export const PREVIEW_BLOCKED_EVENT = "portal-preview-blocked";

/** fetch for such a URL, with the stored gate value of its token. The admin's preview never writes (2026-11-29). */
export function portalApiFetch(url: string, init?: RequestInit) {
  if (url.startsWith(PREVIEW_API) && (init?.method ?? "GET").toUpperCase() !== "GET") {
    if (typeof window !== "undefined") window.dispatchEvent(new Event(PREVIEW_BLOCKED_EVENT));
    return Promise.resolve(new Response(JSON.stringify({ error: "preview" }), { status: 403, headers: { "Content-Type": "application/json" } }));
  }
  return portalFetch(apiToken(url))(url, init);
}
