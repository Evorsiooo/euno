/** A picture ready to upload: shrunk, compressed and named by its content hash. */
export type Prepared = { readonly blob: Blob; readonly contentType: string; readonly hash: string };

export type PictureLimits = { readonly maxUploadBytes: number; readonly maxDimensionPx: number; readonly qualityPercent: number };

/** The size a picture is drawn at: the longer side at most `max`, never made bigger. */
export function fitted(width: number, height: number, max: number): { readonly width: number; readonly height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const encode = (canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/**
 * Shrinks and compresses a chosen file in the browser (ADR 0002). Redrawing also leaves out whatever else the file
 * carried, such as where a photo was taken. Null when the file cannot be read as a picture or stays too big.
 */
export async function preparePicture(file: File, limits: PictureLimits): Promise<Prepared | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  const canvas = document.createElement("canvas");
  const size = fitted(bitmap.width, bitmap.height, limits.maxDimensionPx);
  canvas.width = size.width;
  canvas.height = size.height;
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  const quality = limits.qualityPercent / 100;
  let blob = await encode(canvas, "image/webp", quality);
  // A browser that cannot write webp hands back a png: keep that for a png (it may be see-through), else use jpeg.
  if (blob?.type !== "image/webp") blob = await encode(canvas, file.type === "image/png" ? "image/png" : "image/jpeg", quality);
  if (blob === null || blob.size > limits.maxUploadBytes) return null;
  return { blob, contentType: blob.type, hash: hex(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())) };
}
