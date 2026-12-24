import { describe, expect, it, vi } from "vitest";
import { fitWithin, ImageError, LOGO_MAX_BYTES, PHOTO_MAX_BYTES, shrinkToLimit } from "./image.ts";

const picture = (bytes: number) => new Blob([new Uint8Array(bytes)], { type: "image/webp" });

describe("fitWithin", () => {
  it("leaves an image smaller than the cap unchanged", () => {
    expect(fitWithin(300, 200, 512)).toEqual({ w: 300, h: 200 });
  });

  it("scales a wide image so its longest side equals the cap", () => {
    expect(fitWithin(1024, 512, 512)).toEqual({ w: 512, h: 256 });
  });

  it("scales a tall image so its longest side equals the cap", () => {
    expect(fitWithin(512, 1024, 512)).toEqual({ w: 256, h: 512 });
  });

  it("rounds to whole pixels", () => {
    expect(fitWithin(1000, 333, 512)).toEqual({ w: 512, h: 170 });
  });
});

describe("shrinkToLimit", () => {
  it("keeps the first size that fits, starting at 512 pixels", async () => {
    const encode = vi.fn(async (_file: Blob, side: number) => picture(side === 512 ? LOGO_MAX_BYTES + 1 : 1000));
    const out = await shrinkToLimit(picture(1), LOGO_MAX_BYTES, encode);
    expect(encode.mock.calls.map(([, side]) => side)).toEqual([512, 384]);
    expect(out.size).toBe(1000);
  });

  it("steps down to 256 pixels until the picture fits", async () => {
    const sizes: Record<number, number> = { 512: LOGO_MAX_BYTES + 1, 384: LOGO_MAX_BYTES + 1, 256: 150_000 };
    const encode = vi.fn(async (_file: Blob, side: number) => picture(sizes[side]));
    const out = await shrinkToLimit(picture(1), LOGO_MAX_BYTES, encode);
    expect(encode.mock.calls.map(([, side]) => side)).toEqual([512, 384, 256]);
    expect(out.size).toBe(150_000);
  });

  it("throws a readable message when even 256 pixels is too large", async () => {
    const encode = vi.fn(async () => picture(LOGO_MAX_BYTES + 1));
    const failure = await shrinkToLimit(picture(1), LOGO_MAX_BYTES, encode).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ImageError);
    expect((failure as Error).message).toMatch(/too large/i);
    expect(encode).toHaveBeenCalledTimes(3);
  });

  it("passes on the readable error when the picture cannot be read", async () => {
    const unreadable = new ImageError("We couldn't read that picture.");
    const encode = vi.fn(async () => Promise.reject(unreadable));
    await expect(shrinkToLimit(picture(1), LOGO_MAX_BYTES, encode)).rejects.toBe(unreadable);
  });
});

describe("fitWithin extremes", () => {
  it("keeps at least one pixel on the short side of a very wide image", () => {
    expect(fitWithin(4000, 1, 512).h).toBeGreaterThanOrEqual(1);
  });
});

// Fix round 2: a picture the browser cannot draw throws a DOMException, which must read as an unreadable picture, not as a server error.
describe("shrinkToLimit: a picture that fails while encoding", () => {
  it("gives the plain unreadable-picture message for an error the encoder throws", async () => {
    const broken = async () => {
      throw new DOMException("The image argument is in the broken state.", "InvalidStateError");
    };
    const failure = await shrinkToLimit(new Blob(["x"], { type: "image/png" }), 1000, broken).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ImageError);
    expect((failure as Error).message).toBe("We couldn't read that picture. Please choose a PNG, JPEG or WebP file.");
  });
});

describe("PHOTO_MAX_BYTES", () => {
  it("is the API's photo limit of 100 KB, and shrinkToLimit uses it as it is", async () => {
    expect(PHOTO_MAX_BYTES).toBe(102_400);
    const big = new Blob(["x"], { type: "image/webp" });
    const out = await shrinkToLimit(big, PHOTO_MAX_BYTES, async () => new Blob(["y"], { type: "image/webp" }));
    expect(out.size).toBe(1);
  });
});
