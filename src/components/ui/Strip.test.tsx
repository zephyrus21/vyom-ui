// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { mount } from "@/test/dom.tsx";
import { StripFigure } from "./Strip.tsx";

vi.mock("next/link", () => ({ default: ({ href, ...props }: { href: string } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a href={href} {...props} /> }));

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

describe("StripFigure", () => {
  it("is a link to its page when given an href, with its label, amount and line under it", () => {
    mounted = mount(<StripFigure label="Bills" value="12" under={["₹40 on average"]} href="/bills" />);
    const link = mounted.container.querySelector("a");
    expect(link?.getAttribute("href")).toBe("/bills");
    expect(link?.textContent).toBe("Bills12₹40 on average");
  });

  it("is a button with aria-pressed when given an onClick, underlined in the shop's colour while pressed", () => {
    const onClick = vi.fn();
    mounted = mount(<StripFigure label="In the shop" value="5" onClick={onClick} pressed />);
    const button = mounted.container.querySelector("button");
    expect(button?.getAttribute("aria-pressed")).toBe("true");
    expect(button?.querySelector("p:last-child")?.className).toContain("underline");
    button?.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("is not pressed and not underlined when not chosen", () => {
    mounted = mount(<StripFigure label="In the shop" value="5" onClick={() => {}} />);
    const button = mounted.container.querySelector("button");
    expect(button?.getAttribute("aria-pressed")).toBe("false");
    expect(button?.querySelector("p:last-child")?.className).not.toContain("underline");
  });

  it("is plain text when it links nowhere", () => {
    mounted = mount(<StripFigure label="Owed" value="₹0" />);
    expect(mounted.container.querySelector("a, button")).toBeNull();
    expect(mounted.container.textContent).toBe("Owed₹0");
  });
});
