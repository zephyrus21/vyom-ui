"use client";

import { useState } from "react";

// The product's photo, or its first two letters when there is none or it fails to load, in its category's colour (`tone`).
// The name is shown beside it, so the picture itself has no alt text.
export function ProductThumb({
  productId,
  name,
  photoVersion,
  size,
  tone = "tone-none",
}: {
  productId: string;
  name: string;
  photoVersion: string | null;
  size: number;
  tone?: string;
}) {
  // Remembers which picture failed, so a new version of the photo is tried again.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const box = { width: size, height: size };
  const src = photoVersion === null ? null : `/api/products/${productId}/photo?v=${photoVersion}`;

  if (src !== null && src !== failedSrc) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={size} height={size} style={box} onError={() => setFailedSrc(src)} className="shrink-0 rounded-xl object-cover" />;
  }
  return (
    <div aria-hidden style={box} className={`flex shrink-0 items-center justify-center rounded-xl text-[16px] font-semibold ${tone}`}>
      {/* By characters, so a pair of UTF-16 halves is never split. */}
      {Array.from(name.trim()).slice(0, 2).join("").replace(/^./u, (first) => first.toUpperCase())}
    </div>
  );
}
