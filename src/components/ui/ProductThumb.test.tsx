// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { mount } from "@/test/dom.tsx";
import { ProductThumb } from "./ProductThumb.tsx";

const ID = "11111111-1111-4111-8111-111111111111";

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

describe("ProductThumb", () => {
  it("shows the photo at its versioned URL, with an empty alt beside the visible name", () => {
    mounted = mount(<ProductThumb productId={ID} name="Running shoe" photoVersion="3" size={48} />);
    const img = mounted.container.querySelector("img");
    expect(img?.getAttribute("src")).toBe(`/api/products/${ID}/photo?v=3`);
    expect(img?.getAttribute("alt")).toBe("");
    expect(img?.width).toBe(48);
  });

  it("shows the first two letters of the name when there is no photo", () => {
    mounted = mount(<ProductThumb productId={ID} name="copper wire" photoVersion={null} size={40} />);
    expect(mounted.container.querySelector("img")).toBeNull();
    expect(mounted.container.textContent).toBe("Co");
  });

  it("falls back to the letters when the photo fails to load", () => {
    mounted = mount(<ProductThumb productId={ID} name="Wood screw" photoVersion="1" size={40} />);
    act(() => {
      mounted!.container.querySelector("img")!.dispatchEvent(new Event("error"));
    });
    expect(mounted.container.querySelector("img")).toBeNull();
    expect(mounted.container.textContent).toBe("Wo");
  });
});
