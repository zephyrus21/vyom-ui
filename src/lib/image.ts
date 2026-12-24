// Ported from BT's src/lib/image.ts: a browser-side resize that keeps transparency. Logos are PNG, JPEG or WebP.
export const MAX_IMAGE_DIM = 512;
export const IMAGE_QUALITY = 0.8;
// The API's limit (204,800 bytes). A logo above it is shrunk here, not sent and refused.
export const LOGO_MAX_BYTES = 204_800;
// The API's photo limit (100 KB). Photos are shrunk to it in the browser before they are sent.
export const PHOTO_MAX_BYTES = 102_400;
// Tried in order: the first size whose encoding fits the limit wins.
const LOGO_SIDES = [512, 384, 256] as const;

const READ_FAILED = "We couldn't read that picture. Please choose a PNG, JPEG or WebP file.";
const NOT_A_PICTURE = "Please choose a PNG, JPEG or WebP picture.";

// A message fit to show the user. Anything else thrown while handling a picture is a bug, not a user message.
export class ImageError extends Error {}

/** Scale (w,h) so the longest side is at most `max`, preserving aspect ratio. */
export function fitWithin(w: number, h: number, max: number): { w: number; h: number } {
  const longest = Math.max(w, h);
  if (longest <= max) return { w, h };
  const scale = max / longest;
  // A very wide or tall picture would round its short side to 0, which makes an empty canvas; 1 px is the least that works.
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

async function loadImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new ImageError(READ_FAILED));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Resize to at most `maxSide` on the longest side and encode as WebP. The canvas is not filled, so
 * transparent pixels stay transparent. Browsers that cannot encode WebP return PNG, which is also accepted.
 */
export async function compressImage(file: Blob, maxSide = MAX_IMAGE_DIM): Promise<Blob> {
  if (!file.type.startsWith("image/")) throw new ImageError(NOT_A_PICTURE);
  const img = await loadImage(file);
  const { w, h } = fitWithin(img.naturalWidth, img.naturalHeight, maxSide);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ImageError("We couldn't prepare that picture. Please try another.");
  ctx.drawImage(img, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", IMAGE_QUALITY));
  if (!blob) throw new ImageError("We couldn't prepare that picture. Please try another.");
  return blob;
}

/**
 * Encodes at 512, then 384, then 256 pixels, and returns the first that fits `maxBytes`.
 * `encode` is a parameter so the steps can be tested without a canvas.
 */
export async function shrinkToLimit(
  file: Blob,
  maxBytes: number,
  encode: (file: Blob, maxSide: number) => Promise<Blob> = compressImage,
): Promise<Blob> {
  for (const side of LOGO_SIDES) {
    // Whatever the browser throws while drawing or encoding a picture means it cannot use this file. Only an ImageError
    // reaches the user as it is; anything else would show the generic server-error message.
    const out = await encode(file, side).catch((error: unknown) => {
      throw error instanceof ImageError ? error : new ImageError(READ_FAILED);
    });
    if (out.size <= maxBytes) return out;
  }
  throw new ImageError("That picture is still too large at its smallest size. Please choose a simpler picture.");
}
