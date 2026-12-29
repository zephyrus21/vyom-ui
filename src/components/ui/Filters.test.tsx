// @vitest-environment jsdom
import { act } from "react";
import { expect, it } from "vitest";
import { mount } from "@/test/dom.tsx";
import { Filters } from "./Filters.tsx";

it("keeps tucked filters behind the button on a phone until it is pressed", () => {
  const view = mount(<Filters id="x" search={<input />} tuck quick={<select id="quick" />} more={<p>more</p>} chosen={0} onClear={() => {}} />);
  const box = () => document.getElementById("quick")!.parentElement!.className;
  expect(box()).toContain("max-sm:hidden");
  act(() => view.container.querySelector("button")!.click());
  expect(box()).not.toContain("max-sm:hidden");
  view.unmount();
});
