// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@/test/dom.tsx";
import { axisText, canSplit, Columns, Ring, Steps, Trend } from "./charts.tsx";

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});
const rows = () => [...document.querySelectorAll("tr")].map((r) => r.textContent);

describe("charts", () => {
  it("shortens an axis the Indian way", () => {
    expect([0, 950, 1500, 150000, 25000000, -2500].map((n) => axisText(n, "₹"))).toEqual(["₹0", "₹950", "₹1.5k", "₹1.5L", "₹2.5Cr", "−₹2.5k"]);
  });

  it("splits only parts of one whole", () => {
    expect([[1, 2], [1, 0], [3, -1], []].map((sizes) => canSplit(sizes.map((size) => ({ size }))))).toEqual([true, false, false, false]);
  });

  it("gives a screen reader every amount, below zero too, and nothing of days that had none before", () => {
    mounted = mount(
      <Trend label="Sales" what="Sales" before="Yesterday" currency="₹" points={[
        { key: "a", short: "1", name: "1 Dec", value: "123456.50", before: "10.00" },
        { key: "b", short: "2", name: "2 Dec", value: "-20.00", before: null },
      ]} />,
    );
    expect(rows()).toEqual(["SalesYesterday", "1 Dec₹1,23,456.50₹10", "2 Dec−₹20"]);
    expect(document.querySelectorAll(".recharts-line-curve, .recharts-area-curve")).toHaveLength(2);
  });

  it("draws one column for each amount, and puts a sixth part among the others", () => {
    mounted = mount(
      <>
        <Columns label="Flow" currency="₹" series={["In", "Out"]} items={[{ key: "a", short: "Dec", name: "December", values: ["5.00", "3.00"] }]} />
        <Ring label="Parts" parts={[1, 2, 3, 4, 5, 6, 7].map((n) => ({ key: `${n}`, name: `${n}`, size: n, text: `${n}` }))} />
      </>,
    );
    expect(rows()).toEqual(["InOut", "December₹5₹3"]);
    expect(document.querySelectorAll(".recharts-bar")).toHaveLength(2);
    expect(document.querySelectorAll(".recharts-pie-sector")).toHaveLength(6);
  });

  it("leaves out the steps of nothing", () => {
    mounted = mount(<Steps label="Earned" currency="₹" first={["Profit", "100.00"]} steps={[["Losses", "0.00"], ["Pay", "-130.00"], ["Other", "10.00"]]} last={["Left", "-20.00"]} />);
    const names = [...document.querySelectorAll(".recharts-cartesian-axis-tick-value")].map((t) => t.textContent).filter((t) => /^[A-Z]/.test(t));
    expect(names).toEqual(["Profit", "Pay", "Other", "Left"]);
  });
});

// jsdom has no animation frames, so a column waits in its first position: the frames are run here, then the bars are drawn.
describe("columns", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 16));
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  });
  afterEach(() => vi.unstubAllGlobals());
  const drawn = () => act(() => new Promise((done) => setTimeout(done, 1000)));
  const fills = () => [...document.querySelectorAll("path.recharts-rectangle")].map((p) => p.getAttribute("fill"));

  it("draws the column named in full colour and the others faded, with each amount above it", async () => {
    mounted = mount(
      <Columns label="Sales" currency="₹" series={["Sales"]} full="b" labels items={[
        { key: "a", short: "27", name: "Sunday 27", values: ["100.00"] },
        { key: "b", short: "28", name: "Monday 28", values: ["200.00"] },
      ]} />,
    );
    await drawn();
    expect(fills()).toEqual(["color-mix(in oklab, var(--color-primary-ink) 26%, white)", "var(--color-primary-ink)"]);
    expect([...document.querySelectorAll("text")].map((t) => t.textContent)).toEqual(expect.arrayContaining(["₹100", "₹200"]));
  });

  it("tells the figures before in the table and the tooltip only, never as a column", async () => {
    mounted = mount(<Columns label="Sales" currency="₹" series={["Sales"]} compare="The 7 days before" items={[{ key: "a", short: "27", name: "Sunday 27", values: ["100.00"], before: "50.00" }]} />);
    await drawn();
    expect(rows()).toEqual(["SalesThe 7 days before", "Sunday 27₹100₹50"]);
    expect(fills()).toHaveLength(1);
  });

  it("takes the colours and the height it is given, and on a dark band draws its ink in the current colour", async () => {
    mounted = mount(
      <Columns label="Hours" currency="₹" series={["Today", "Last Monday"]} colors={["currentColor", "color-mix(in srgb, currentColor 35%, transparent)"]} dark height={120} items={[{ key: "9", short: "9", name: "9 am", values: ["300.00", "200.00"] }]} />,
    );
    await drawn();
    expect(fills()).toEqual(["currentColor", "color-mix(in srgb, currentColor 35%, transparent)"]);
    expect([...document.querySelectorAll("svg text")].some((t) => t.getAttribute("fill") === "currentColor")).toBe(true);
    expect(document.querySelector(".recharts-responsive-container")!.getAttribute("style")).toContain("height: 120px");
    expect(document.querySelector('[role="group"] .text-current')).not.toBeNull(); // the legend
  });
});
