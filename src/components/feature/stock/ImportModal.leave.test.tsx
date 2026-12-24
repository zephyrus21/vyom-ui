// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { SESSION_ENDED, api, sessionHasEnded } from "@/lib/api.ts";
import { apiError, json, makeMe, mount } from "@/test/dom.tsx";
import { ImportModal } from "./ImportModal.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/stock" }));

// Its own file: the session flag in lib/api.ts is set for the life of the module, so the session-ended case runs last here.
Element.prototype.scrollIntoView = vi.fn(); // jsdom has no scrolling
const PREVIEW = { products: 2, variants: 3, newCategories: [], detailLabels: [], errors: [], moreErrors: 0, openingRows: 0 };
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

function leavingEvent() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event;
}

// Mounts the session provider first, as the signed-in page does, then the dialog, and starts an import that never answers.
async function startImport() {
  const me = makeMe({ role: "Owner" });
  const pending = new Promise<Response>(() => {});
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.includes("/products/import/preview") ? json(200, PREVIEW) : pending)));
  const page = mount(
    <SessionProvider me={me}>
      <ImportModal onClose={() => {}} onDone={() => {}} />
    </SessionProvider>,
  );
  const input = page.container.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File(["x"], "products.csv", { type: "text/csv" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  act(() => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
  const importButton = [...page.container.querySelectorAll("button")].find((b) => b.textContent === "Import")!;
  act(() => importButton.click());
  await settle();
  return page;
}

describe("ImportModal: leaving the page", () => {
  it("asks before the page is left while the import runs", async () => {
    const page = await startImport();
    expect(leavingEvent().defaultPrevented).toBe(true);
    page.unmount();
    vi.unstubAllGlobals();
  });

  it("a session-ended listener sees the flag already set, so the page knows it need not ask", async () => {
    let seen: boolean | undefined;
    const listener = () => {
      seen = sessionHasEnded();
    };
    window.addEventListener(SESSION_ENDED, listener);
    vi.stubGlobal("fetch", vi.fn(async () => apiError(401, "UNAUTHENTICATED", "Please sign in.")));
    await act(async () => {
      await api("GET", "/products").catch(() => {});
    });
    window.removeEventListener(SESSION_ENDED, listener);
    expect(seen).toBe(true);
  });

  it("does not ask once the session has ended, even though the provider reloads first", async () => {
    const page = await startImport();
    vi.stubGlobal("fetch", vi.fn(async () => apiError(401, "UNAUTHENTICATED", "Please sign in.")));
    // The real order: the call fails, the provider's listener reloads, and the dialog's beforeunload runs after it.
    await act(async () => {
      await api("GET", "/products").catch(() => {});
    });
    expect(leavingEvent().defaultPrevented).toBe(false);
    page.unmount();
  });
});
