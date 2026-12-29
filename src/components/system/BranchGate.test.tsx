// @vitest-environment jsdom
import { useEffect, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { makeMe, mount, typeInto } from "@/test/dom.tsx";
import { SessionProvider } from "./SessionProvider.tsx";
import { BranchGate } from "./BranchGate.tsx";

const route = vi.hoisted(() => ({ path: "/settings" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => route.path }));

function Form() {
  const [value, setValue] = useState("");
  return <input aria-label="New password" value={value} onChange={(event) => setValue(event.target.value)} />;
}

const mounted = vi.fn();
function Page() {
  useEffect(() => {
    mounted();
  }, []);
  return <p>Branch page</p>;
}

const noBranch = () => makeMe({ role: "Staff", permissions: [], branches: [] });

describe("BranchGate", () => {
  it("keeps the form's typed text when a branch is given to someone who had none", () => {
    route.path = "/settings";
    const staff = noBranch();
    const page = (me: typeof staff) => (
      <SessionProvider me={me}>
        <BranchGate>
          <Form />
        </BranchGate>
      </SessionProvider>
    );
    const { container, rerender, unmount } = mount(page(staff));
    const input = container.querySelector("input")!;
    typeInto(input, "half typed");
    rerender(page(makeMe({ role: "Staff", permissions: [] })));
    expect(container.querySelector("input")).toBe(input);
    expect(input.value).toBe("half typed");
    unmount();
  });

  it("shows the notice, and no branch page, to someone with no branch on a branch page", () => {
    route.path = "/stock";
    mounted.mockClear();
    const view = mount(
      <SessionProvider me={noBranch()}>
        <BranchGate>
          <Page />
        </BranchGate>
      </SessionProvider>,
    );
    expect(view.container.textContent).toContain("You have not been assigned to a branch.");
    expect(view.container.textContent).not.toContain("Branch page");
    expect(mounted).not.toHaveBeenCalled();
    view.unmount();
  });

  it("still renders Settings to someone with no branch, under the notice", () => {
    route.path = "/settings";
    const view = mount(
      <SessionProvider me={noBranch()}>
        <BranchGate>
          <Page />
        </BranchGate>
      </SessionProvider>,
    );
    expect(view.container.textContent).toContain("You have not been assigned to a branch.");
    expect(view.container.textContent).toContain("Branch page");
    view.unmount();
  });

  it("renders the page with no notice to someone who has a branch", () => {
    route.path = "/stock";
    const view = mount(
      <SessionProvider me={makeMe({ role: "Staff", permissions: [] })}>
        <BranchGate>
          <Page />
        </BranchGate>
      </SessionProvider>,
    );
    expect(view.container.textContent).not.toContain("You have not been assigned to a branch.");
    expect(view.container.textContent).toContain("Branch page");
    view.unmount();
  });
});

describe("the notice's place", () => {
  it("joins the top of the page from lg, as the sheets do, on every page but Billing", () => {
    route.path = "/dashboard";
    const view = mount(
      <SessionProvider me={noBranch()}>
        <BranchGate>
          <Page />
        </BranchGate>
      </SessionProvider>,
    );
    const box = view.container.querySelector('[role="status"]')!.parentElement!;
    expect(box.className).toContain("lg:rounded-none");
    expect(box.className).not.toContain("border");
    view.unmount();

    route.path = "/billing";
    const billing = mount(
      <SessionProvider me={noBranch()}>
        <BranchGate>
          <Page />
        </BranchGate>
      </SessionProvider>,
    );
    expect(billing.container.querySelector('[role="status"]')!.className).toContain("border");
    billing.unmount();
    route.path = "/settings";
  });
});
