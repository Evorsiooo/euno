/**
 * The first `maxBytes` of a file, never more. Asks for them with a `Range` header; a server that sends the whole file
 * anyway is read only that far and then cancelled. Rejects on any other answer.
 * A single `bytes=a-b` range needs no CORS preflight
 * (https://developer.mozilla.org/en-US/docs/Glossary/CORS-safelisted_request_header); a browser that sends one anyway
 * needs the bucket's CORS rule to allow `range`, and otherwise this rejects.
 */
export async function fetchHead(url: string, maxBytes: number, signal: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(url, { headers: { Range: `bytes=0-${maxBytes - 1}` }, signal });
  if ((response.status !== 200 && response.status !== 206) || response.body === null) throw new Error("no head");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value.subarray(0, maxBytes - total));
    total += value.length;
  }
  void reader.cancel().catch(() => undefined);
  const out = new Uint8Array(Math.min(total, maxBytes));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out.buffer;
}
