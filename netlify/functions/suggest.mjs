// GET /api/suggest?q=<saisie> — autocomplétion d'adresse (proxy, source masquée).
import { suggest } from './lib/ban.mjs';

const cache = new Map();
const TTL = 60000;

export async function handler(event) {
  const q = (event.queryStringParameters?.q ?? '').trim().slice(0, 120);
  if (q.length < 3) return resp(200, []);

  const hit = cache.get(q);
  if (hit && Date.now() - hit.t < TTL) return resp(200, hit.body);

  let body = [];
  try {
    body = await suggest(q);
  } catch { /* suggestions vides en cas d'indisponibilité */ }
  cache.set(q, { t: Date.now(), body });
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return resp(200, body);
}

function resp(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body),
  };
}
