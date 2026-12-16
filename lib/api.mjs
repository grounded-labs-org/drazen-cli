// Calls to app.drazen.ai. The base URL is public; the token lives only in
// ~/.drazen/config.json and goes out as a bearer header, never in argv logs.
import { readConfig } from './config.mjs';

const DEFAULT_BASE = 'https://app.drazen.ai';

// DRAZEN_API_URL exists for local development. The token goes wherever it
// points, so only Drazen's own hosts and localhost are accepted; anything else
// is refused rather than quietly sent the token.
export function resolveBase(raw) {
  if (!raw) return DEFAULT_BASE;
  let url;
  try { url = new URL(raw); } catch { throw new Error(`DRAZEN_API_URL is not a valid URL: ${raw}`); }
  const host = url.hostname;
  const drazen = url.protocol === 'https:' && (host === 'drazen.ai' || host.endsWith('.drazen.ai'));
  const local = url.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1');
  if (!drazen && !local) {
    throw new Error(`DRAZEN_API_URL points at ${url.origin}, which is not a Drazen server. Unset it to use ${DEFAULT_BASE}.`);
  }
  return url.origin;
}

let base;
export function apiBase() {
  base ??= resolveBase(process.env.DRAZEN_API_URL);
  return base;
}

export async function api(path, { method = 'GET', body, auth = true } = {}) {
  const API_BASE = apiBase();
  if (API_BASE !== DEFAULT_BASE) process.stderr.write(`drazen: using ${API_BASE} (DRAZEN_API_URL)\n`);
  const headers = { 'content-type': 'application/json' };
  if (auth) {
    const { token } = readConfig();
    if (!token) throw new Error('Not signed in on this machine yet. Run init or login to sign in.');
    headers.authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) {
    const message = auth && res.status === 401
      ? 'This machine is signed out (sign-ins expire after 90 days unused, or were signed out). Sign in again with the login command.'
      : data.error || `Request failed (${res.status})`;
    const err = new Error(message);
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}
