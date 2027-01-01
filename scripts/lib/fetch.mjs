// Asks an address for its whole answer, inside a time and a size limit.

const FETCH_TIMEOUT_MS = 10_000;
/** No feed or picture comes near this; whatever does is not one. */
const FETCH_MAX_BYTES = 12 * 1024 * 1024;

/** The body, given up on as soon as it runs past `limit`: a length the server
    states is only a claim. */
async function readAtMost(response, limit, url) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > limit) throw new Error(`more than ${limit} bytes from ${url}`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The whole answer, body included, inside the timeout and the size limit. */
export async function fetchWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    const body = await readAtMost(response, FETCH_MAX_BYTES, url);
    return new Response(body, { status: response.status, headers: response.headers });
  } finally {
    clearTimeout(timer);
  }
}
