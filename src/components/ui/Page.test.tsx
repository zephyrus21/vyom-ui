// @vitest-environment jsdom

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mount } from "@/test/dom.tsx";
import { card, Page, Sheet } from "./Page.tsx";

it("lays white cards on a grey sheet, on every page", () => {
  document.body.innerHTML = renderToStaticMarkup(<Page><div className={card}>List</div></Page>);
  expect(document.querySelector(".bg-panel")!.textContent).toBe("List");
  expect(document.querySelector(".bg-panel")!.closest(".bg-surface")).not.toBeNull();
});

it("keeps the sheet white where there are no cards", () => {
  document.body.innerHTML = renderToStaticMarkup(<Sheet white>Shops</Sheet>);
  expect(document.querySelector(".bg-surface")).toBeNull();
  expect(document.querySelector(".bg-panel")!.textContent).toBe("Shops");
});

describe("a page's buttons", () => {
  let view: ReturnType<typeof mount> | undefined;
  afterEach(() => {
    view?.unmount();
    view = undefined;
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  it.each([["on a phone", false], ["on a wide screen", true]])("stand at the head of the page, the main one last, and the name is left to the top, %s", (_, wide) => {
    vi.stubGlobal("matchMedia", () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));
    view = mount(<Page main={<button>New</button>} actions={<button>Import</button>}>List</Page>);
    expect([...view.container.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Import", "New"]);
    expect(view.container.textContent).toBe("ImportNewList");
    expect(document.querySelector("h1")).toBeNull();
  });
});
