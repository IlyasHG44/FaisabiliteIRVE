// Fetch avec timeout — borne chaque source pour tenir dans la fenêtre de la fonction.
const DEFAULT_TIMEOUT_MS = 8000;

export async function timedFetch(url, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
