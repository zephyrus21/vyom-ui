// Printing through the browser. A copy of the document goes straight under <body>, and while it is there the print
// styles in globals.css show nothing else: no menu, no dialog, no theme.

export type Paper = 80 | 58 | "a4";

const KEY = "vyom-paper";

export function readPaper(): Paper {
  try {
    const stored = localStorage.getItem(KEY);
    return stored === "58" ? 58 : stored === "a4" ? "a4" : 80;
  } catch {
    return 80;
  }
}

export function savePaper(paper: Paper): void {
  try {
    localStorage.setItem(KEY, String(paper));
  } catch {
    // Storage is blocked: the choice lasts as long as the screen.
  }
}

// Only the paper uses its font, so nothing else has fetched it, and print() does not wait for a font.
export function loadPaperFont(): void {
  const family = getComputedStyle(document.documentElement).getPropertyValue("--font-figtree");
  if (!family) return;
  // A failed fetch leaves the system font; "₹" is in another file than the letters.
  for (const weight of [400, 500, 600, 700, 800]) document.fonts?.load(`${weight} 1em ${family}`, "A₹").catch(() => {});
}

let cleanUp: (() => void) | null = null;

/** `landscape` is for A4 only: a wide table lies sideways. */
export function printPaper(node: HTMLElement, paper: Paper, landscape = false): void {
  cleanUp?.();

  const root = document.createElement("div");
  root.id = "print-root";
  root.dataset.paper = String(paper);
  root.setAttribute("aria-hidden", "true");
  root.inert = true;
  root.append(node.cloneNode(true));
  document.body.append(root);
  document.documentElement.dataset.printing = "";

  const style = document.createElement("style");
  style.dataset.print = "";
  let page = `size: A4${landscape ? " landscape" : ""}; margin: 10mm; @bottom-right { content: "Page " counter(page) " of " counter(pages); font-size: 8pt; }`;
  if (paper !== "a4") {
    // A roll has no page height, and CSS has no "as long as needed", so the page is as long as this slip. It is never
    // shorter than it is wide, or the browser would turn it sideways.
    const height = Math.ceil((root.getBoundingClientRect().height * 25.4) / 96) + 4;
    page = `size: ${paper}mm ${Math.max(height, paper + 1)}mm; margin: 0;`;
  }
  style.textContent = `@page { ${page} }`;
  document.head.append(style);

  // A computer says when printing is over, also when cancelled. A phone may say so before it has made the preview, so
  // there the copy stays (unseen) until the screen is touched again.
  const afterPrint = () => {
    if (!window.matchMedia?.("(pointer: coarse)").matches) done();
  };
  const done = () => {
    root.remove();
    style.remove();
    delete document.documentElement.dataset.printing;
    window.removeEventListener("afterprint", afterPrint);
    window.removeEventListener("pointerdown", done, true);
    window.removeEventListener("keydown", done, true);
    cleanUp = null;
  };
  cleanUp = done;
  window.addEventListener("afterprint", afterPrint);
  window.addEventListener("pointerdown", done, true);
  window.addEventListener("keydown", done, true);

  window.print();
}
