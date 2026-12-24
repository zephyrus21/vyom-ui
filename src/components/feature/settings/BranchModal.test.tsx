// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { apiError, B1, branchRow, button, errorFor, field, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import { BranchModal } from "./BranchModal.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

const stored = branchRow({ id: B1, name: "Main", code: "MN", address: "1 Road", phone: "9876543210", gstin: "29ABCDE1234F1Z5", gstStateCode: "29" });
const staff = makeMe({ role: "Staff", permissions: ["store.settings"], branches: [{ id: B1, name: "Main", code: "MN", isOpen: true }] });

const renderModal = (me: ReturnType<typeof makeMe>, props: Partial<Parameters<typeof BranchModal>[0]> = {}) => {
  mounted = mount(
    <SessionProvider me={me}>
      <BranchModal mode="edit" branch={stored} onClose={() => {}} onSaved={() => {}} {...props} />
    </SessionProvider>,
  );
};

// The state is a list: what a choice in it reports.
const choose = (control: Element, value: string) =>
  act(() => {
    (control as HTMLSelectElement).value = value;
    control.dispatchEvent(new Event("change", { bubbles: true }));
  });

describe("BranchModal state", () => {
  it("is chosen from the states by code and name, and an unlisted stored code stays", () => {
    renderModal(makeMe(), { branch: { ...stored, gstStateCode: "99", gstin: "" } });
    const state = field(document.body, "GST state code") as unknown as HTMLSelectElement;
    expect(state.value).toBe("99");
    expect([...state.options].map((o) => o.textContent)).toContain("27 Maharashtra");
  });
});

describe("BranchModal for staff", () => {
  it("gives inputs only for name, address and phone; the rest is plain text", () => {
    renderModal(staff);
    expect(field(document.body, "Branch name")).toBeTruthy();
    expect(field(document.body, "Address")).toBeTruthy();
    expect(field(document.body, "Phone")).toBeTruthy();
    expect(document.querySelector('input[name="code"]')).toBeNull();
    expect(document.querySelector('input[name="gstin"]')).toBeNull();
    expect(document.querySelector('input[name="gstStateCode"]')).toBeNull();
    expect(document.body.textContent).toContain("MN");
    expect(document.body.textContent).toContain("29ABCDE1234F1Z5");
  });

  it("sends only the fields they changed", async () => {
    const fetchMock = vi.fn(async () => json(200, { ...stored, name: "Main Street" }));
    vi.stubGlobal("fetch", fetchMock);
    renderModal(staff);
    typeInto(field(document.body, "Branch name"), "Main Street");
    await act(async () => button(document.body, "Save branch").click());
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    expect(calls.find(([, init]) => init.method === "PATCH")![1].body).toBe(JSON.stringify({ name: "Main Street" }));
  });
});

describe("BranchModal for the Owner", () => {
  it("says the GST state code must match the GSTIN, and sends nothing", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderModal(makeMe(), { mode: "create", branch: undefined });
    typeInto(field(document.body, "Branch name"), "Park");
    typeInto(field(document.body, "Branch code"), "PK");
    typeInto(field(document.body, "GSTIN"), "29ABCDE1234F1Z5");
    choose(field(document.body, "GST state code"), "27");
    await act(async () => button(document.body, "Add branch").click());
    expect(fetchMock).not.toHaveBeenCalled();
    const state = field(document.body, "GST state code");
    expect(errorFor(state)).toBe("The GST state code must match the first two digits of the GSTIN.");
  });

  it("shows a taken branch code next to the code field, with the API's message, and keeps the typed values", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => apiError(409, "BRANCH_CODE_TAKEN", "That branch code can't be used. Try another.")));
    renderModal(makeMe(), { mode: "create", branch: undefined });
    typeInto(field(document.body, "Branch name"), "Park");
    typeInto(field(document.body, "Branch code"), "MN");
    await act(async () => button(document.body, "Add branch").click());
    const code = field(document.body, "Branch code");
    expect(code.getAttribute("aria-invalid")).toBe("true");
    expect(errorFor(code)).toBe("That branch code can't be used. Try another.");
    expect(field(document.body, "Branch name").value).toBe("Park");
  });
});

describe("BranchModal edits", () => {
  it("an untouched field takes the branch's new saved value, and a typed one keeps the typed text", () => {
    mounted = mount(
      <SessionProvider me={makeMe()}>
        <BranchModal mode="edit" branch={stored} onClose={() => {}} onSaved={() => {}} />
      </SessionProvider>,
    );
    typeInto(field(document.body, "Address"), "Typed address");
    mounted.rerender(
      <SessionProvider me={makeMe()}>
        <BranchModal mode="edit" branch={{ ...stored, name: "Main Road", address: "Saved address" }} onClose={() => {}} onSaved={() => {}} />
      </SessionProvider>,
    );
    expect(field(document.body, "Branch name").value).toBe("Main Road");
    expect(field(document.body, "Address").value).toBe("Typed address");
  });

  it("spaces alone do not enable Save", () => {
    renderModal(makeMe());
    typeInto(field(document.body, "Branch name"), "Main   ");
    expect(button(document.body, "Save branch").disabled).toBe(true);
  });

  it("a created branch is reported as added, and the list shows its own error, when the list cannot be reloaded", async () => {
    const onSaved = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method === "POST" ? json(201, { id: B1 }) : apiError(500, "INTERNAL", "Something went wrong. Please try again."),
      ),
    );
    renderModal(makeMe(), { mode: "create", branch: undefined, onSaved });
    typeInto(field(document.body, "Branch name"), "Park");
    typeInto(field(document.body, "Branch code"), "PK");
    await act(async () => button(document.body, "Add branch").click());
    expect(onSaved).toHaveBeenCalledWith(undefined);
    expect(document.body.textContent).not.toContain("Something went wrong");
  });

  it("does not close on Escape or a backdrop click while the save runs", () => {
    const onClose = vi.fn();
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    renderModal(makeMe(), { onClose });
    typeInto(field(document.body, "Branch name"), "Main Street");
    act(() => button(document.body, "Save branch").click());
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    act(() => {
      (document.querySelector('[role="dialog"]')!.parentElement as HTMLElement).click();
    });
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("BranchModal types in every field", () => {
  it("erases each field and restores it without a crash", () => {
    renderModal(makeMe());
    for (const label of ["Branch name", "Branch code", "Address", "Phone", "GSTIN", "GST state code"]) {
      const original = field(document.body, label).value;
      const put = (value: string) => (field(document.body, label).tagName === "SELECT" ? choose(field(document.body, label), value) : act(() => typeInto(field(document.body, label), value)));
      put("");
      put(original);
    }
    expect(field(document.body, "Branch name").value).toBe("Main");
    expect(field(document.body, "Address").value).toBe("1 Road");
  });

  it("a branch typed into from empty and erased again does not crash", () => {
    mounted?.unmount();
    mounted = mount(
      <SessionProvider me={makeMe()}>
        <BranchModal mode="create" onClose={() => {}} onSaved={() => {}} />
      </SessionProvider>,
    );
    for (const label of ["Branch name", "Address"]) {
      act(() => typeInto(field(document.body, label), "x"));
      act(() => typeInto(field(document.body, label), ""));
    }
    expect(field(document.body, "Branch name").value).toBe("");
  });
});

describe("BranchModal GST scheme", () => {
  const sentBody = (fetchMock: ReturnType<typeof vi.fn>) => JSON.parse((fetchMock.mock.calls as unknown as [string, RequestInit][]).find(([, init]) => init.body)![1].body as string);
  const owner = makeMe({ role: "Owner" });
  const scheme = () => document.querySelector<HTMLSelectElement>("#branch-scheme");

  it("is chosen by the Owner for a branch with a GSTIN, and starts as regular", async () => {
    const fetchMock = vi.fn(async () => json(200, stored));
    vi.stubGlobal("fetch", fetchMock);
    renderModal(owner);
    expect(scheme()!.value).toBe("regular");
    act(() => {
      scheme()!.value = "composition";
      scheme()!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => button(document.body, "Save branch").click());
    expect(sentBody(fetchMock)).toEqual({ gstScheme: "composition" });
  });

  it("is not offered without a GSTIN", () => {
    renderModal(owner, { branch: { ...stored, gstin: "", gstStateCode: "" } });
    expect(scheme()).toBeNull();
  });

  it("is left as stored when something else is saved, and shown to staff as text", async () => {
    const fetchMock = vi.fn(async () => json(200, stored));
    vi.stubGlobal("fetch", fetchMock);
    renderModal(staff, { branch: { ...stored, gstScheme: "composition" } });
    expect(scheme()).toBeNull();
    expect(document.body.textContent).toContain("Composition");
    typeInto(field(document.body, "Branch name"), "Main Street");
    await act(async () => button(document.body, "Save branch").click());
    expect(sentBody(fetchMock)).toEqual({ name: "Main Street" });
  });
});

describe("BranchModal bank accounts", () => {
  const A = "11111111-1111-4111-8111-111111111111";
  const C = "22222222-2222-4222-8222-222222222222";
  const serve = (names: string[]) => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "PATCH"
        ? json(200, stored)
        : json(200, {
            accounts: names.map((name, i) => ({ id: [A, C][i]!, name, archived: false, inUse: true })),
            branches: [{ id: B1, name: "Main", upiAccountId: A, cardAccountId: A }],
          }),
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };

  it("offers no accounts when there is only one", async () => {
    serve(["Bank"]);
    renderModal(staff);
    await act(async () => {});
    expect(document.body.textContent).not.toContain("UPI money goes to");
  });

  it("sends the account chosen, when there are several", async () => {
    const fetchMock = serve(["Bank", "Paytm"]);
    renderModal(staff);
    await act(async () => {});
    choose(field(document.body, "UPI money goes to"), C);
    await act(async () => button(document.body, "Save branch").click());
    const patch = (fetchMock.mock.calls as unknown as [string, RequestInit][]).find(([, init]) => init.method === "PATCH")!;
    expect(patch[1].body).toBe(JSON.stringify({ upiAccountId: C }));
  });
});
