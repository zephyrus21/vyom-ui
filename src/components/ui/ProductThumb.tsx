"use client";

import { useState } from "react";

// The product's photo, or its first letter in the shop's colours when there is none or it fails to load.
// The name is shown beside it, so the picture itself has no alt text.
export function ProductThumb({
  productId,
  name,
  photoVersion,
  size,
}: {
  productId: string;
  name: string;
  photoVersion: string | null;
  size: number;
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
    <div aria-hidden style={box} className="flex shrink-0 items-center justify-center rounded-xl bg-primary text-[15px] font-extrabold text-on-primary">
      {name.trim().charAt(0).toUpperCase()}
    </div>
  );
}
