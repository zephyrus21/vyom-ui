// @vitest-environment jsdom

import { renderToStaticMarkup } from "react-dom/server";
import { Boxes } from "lucide-react";
import { expect, it } from "vitest";
import { Block, DarkPanel } from "./DarkPanel.tsx";

it("names the panel, and makes a block a link, a button or plain text by what it does", () => {
  document.body.innerHTML = renderToStaticMarkup(
    <DarkPanel name="Stock in numbers" label="Stock value" value="₹50">
      <Block icon={Boxes} label="Low" value={4} href="/stock?show=low" />
      <Block icon={Boxes} label="Due" value={2} onClick={() => {}} pressed />
      <Block icon={Boxes} label="All" value={9} />
    </DarkPanel>,
  );
  const panel = document.querySelector('section[aria-label="Stock in numbers"]')!;
  expect(panel.querySelector("h2")!.textContent).toBe("Stock value");
  expect(panel.querySelector("p")!.textContent).toBe("₹50");
  expect([...panel.querySelectorAll("[data-figure]")].map((b) => [b.tagName, b.getAttribute("href"), b.getAttribute("aria-pressed"), b.textContent])).toEqual([
    ["A", "/stock?show=low", null, "Low4"],
    ["BUTTON", null, "true", "Due2"],
    ["DIV", null, null, "All9"],
  ]);
});
