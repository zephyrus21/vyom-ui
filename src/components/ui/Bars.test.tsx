// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { button, mount } from "@/test/dom.tsx";
import { Bars } from "./Bars.tsx";

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

describe("Bars", () => {
  it("scales to the highest, names every bar, gives none to a day below zero, and says which one is pressed", () => {
    mounted = mount(
      <Bars
        label="Sales by day"
        currency="₹"
        items={[
          { key: "a", short: "1 Dec", name: "1 December", value: "500.00" },
          { key: "b", short: "2 Dec", name: "2 December", value: "1000.00" },
          { key: "c", short: "3 Dec", name: "3 December", value: "-20.00" },
        ]}
      />,
    );
    const heights = [...document.querySelectorAll<HTMLElement>("[data-bar]")].map((bar) => bar.style.height);
    expect(heights).toEqual(["50%", "100%", "0%"]);
    const readout = () => document.querySelector('[aria-live="polite"]')!.textContent;
    expect(readout()).toBe("Highest: ₹1,000, 2 December");
    act(() => button(document.body, "3 December, −₹20").click());
    expect(readout()).toBe("3 December: −₹20");
  });
});
