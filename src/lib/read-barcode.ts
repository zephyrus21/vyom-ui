/** What a barcode in the picture says, or null while there is none. */
export type BarcodeReader = (video: HTMLVideoElement) => Promise<string | null>;

type Native = { new (o: { formats: string[] }): { detect: (from: HTMLVideoElement) => Promise<{ rawValue: string }[]> }; getSupportedFormats: () => Promise<string[]> };
const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"];

/** The browser's own reader (Android). iPhones have none: theirs is fetched then, from this site. */
export async function barcodeReader(): Promise<BarcodeReader> {
  const Detector = (window as { BarcodeDetector?: Native }).BarcodeDetector;
  // Some browsers have the name but read nothing.
  const formats = Detector ? (await Detector.getSupportedFormats().catch(() => [])).filter((f) => FORMATS.includes(f)) : [];
  if (Detector && formats.includes("ean_13")) {
    const detector = new Detector({ formats });
    return async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
  }
  const { prepareZXingModule, readBarcodes } = await import("zxing-wasm/reader");
  await prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? new URL("zxing-wasm/reader/zxing_reader.wasm", import.meta.url).href : prefix + path) },
    fireImmediately: true,
  });
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  return async (video) => {
    if (video.videoWidth === 0) return null;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    context.drawImage(video, 0, 0);
    const [found] = await readBarcodes(context.getImageData(0, 0, canvas.width, canvas.height), {
      formats: ["EAN13", "EAN8", "UPCA", "UPCE", "Code128", "Code39", "ITF", "QRCode"],
      maxNumberOfSymbols: 1,
    });
    if (!found?.isValid) return null;
    // As a scanner sends it: twelve digits, without the 0 that makes it an EAN.
    return found.format === "UPCA" && found.text.length === 13 ? found.text.slice(1) : found.text;
  };
}
