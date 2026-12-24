import { billCode, codeBars } from "@/lib/bill-code.ts";

const PX_PER_MM = 96 / 25.4;
const HEIGHT_MM = 10;

// `module` is the narrowest bar in mm. The path is scaled to it directly, with no viewBox: a viewBox stretches to the
// box, which the browser rounds to whole pixels, and the bars would drift off the printer's dots.
export function BillBarcode({ number, module }: { number: string; module: number }) {
  const { width, path } = codeBars(billCode(number));
  return (
    <div className="break-inside-avoid text-center">
      <svg
        data-barcode=""
        aria-hidden
        shapeRendering="crispEdges"
        style={{ width: `${width * module}mm`, height: `${HEIGHT_MM}mm` }}
        className="mx-auto block fill-current"
      >
        <path d={path} transform={`scale(${module * PX_PER_MM} ${HEIGHT_MM * PX_PER_MM})`} />
      </svg>
      <div>{number}</div>
    </div>
  );
}
