/** Checks on S3 range-read answers: the right status, and never more bytes than asked for. */

async function cancelBodySafely(res: Response): Promise<void> {
  if (res.body !== null) await res.body.cancel();
}

export async function assertValidRangeResponse(res: Response, expectedBytes: number, label: string): Promise<void> {
  if (res.status === 404) {
    await cancelBodySafely(res);
    throw new Error(`Object not found: ${label}`);
  }
  if (res.status !== 206) {
    await cancelBodySafely(res);
    throw new Error(`S3 range GET expected 206 Partial Content but got ${res.status} for ${label}`);
  }
  const contentRange = res.headers.get("content-range");
  const rangeMatch = contentRange === null ? null : /^bytes (\d+)-(\d+)\/(?:\d+|\*)$/.exec(contentRange);
  if (rangeMatch !== null && Number(rangeMatch[2]) - Number(rangeMatch[1]) + 1 > expectedBytes) {
    await cancelBodySafely(res);
    throw new Error(`S3 range GET content-range (${contentRange}) exceeds ${expectedBytes} bytes for ${label}`);
  }
  const rawLength = res.headers.get("content-length");
  if (rawLength !== null) {
    const declared = Number(rawLength);
    if (!Number.isFinite(declared) || declared < 0 || declared > expectedBytes) {
      await cancelBodySafely(res);
      throw new Error(`S3 range GET content-length (${rawLength}) exceeds ${expectedBytes} bytes for ${label}`);
    }
  }
}

function concatByteChunks(chunks: readonly Uint8Array[], total: number): Uint8Array {
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

export async function readBoundedResponseBytes(res: Response, maxBytes: number, label: string): Promise<Uint8Array> {
  if (res.body === null) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error(`S3 range GET exceeded expected ${maxBytes} bytes for ${label}`);
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`S3 range GET exceeded expected ${maxBytes} bytes for ${label}`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return concatByteChunks(chunks, total);
}
