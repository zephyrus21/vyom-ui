// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import BillingPage from "@/app/(app)/billing/page.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { makeMe, mount } from "@/test/dom.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/feature/billing/Billing.tsx", () => ({ Billing: () => <p>the bill</p> }));

let view: ReturnType<typeof mount> | undefined;
afterEach(() => view?.unmount());

describe("the billing page at a typed address", () => {
  it("shows the screen only with bill.create", () => {
    view = mount(
      <SessionProvider me={makeMe({ role: "Staff", permissions: ["stock.view"] })}>
        <BillingPage />
      </SessionProvider>,
    );
    expect(view.container.textContent).toContain(ERROR_MESSAGES.FORBIDDEN);
    view.unmount();
    view = mount(
      <SessionProvider me={makeMe({ role: "Staff", permissions: ["bill.create"] })}>
        <BillingPage />
      </SessionProvider>,
    );
    expect(view.container.textContent).toContain("the bill");
  });
});
