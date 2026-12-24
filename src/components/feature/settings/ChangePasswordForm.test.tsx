// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiError, button, errorFor, field, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { ChangePasswordForm } from "./ChangePasswordForm.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

const renderForm = (forced = false) => {
  mounted = mount(<SessionProvider me={makeMe()}><ChangePasswordForm forced={forced} /></SessionProvider>);
};

describe("ChangePasswordForm", () => {
  it("checks that the new passwords match before sending anything", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderForm();
    typeInto(field(document.body, "Current password"), "old-password");
    typeInto(field(document.body, "New password"), "new-password-1");
    typeInto(field(document.body, "Confirm new password"), "new-password-2");
    await act(async () => button(document.body, "Save new password").click());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(errorFor(field(document.body, "Confirm new password") as HTMLInputElement)).toBe("The new passwords don't match.");
  });

  it("shows a wrong current password next to its field, and keeps what was typed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => apiError(400, "WRONG_CURRENT_PASSWORD", "The current password isn't right.")));
    renderForm();
    typeInto(field(document.body, "Current password"), "wrong-password");
    typeInto(field(document.body, "New password"), "new-password-1");
    typeInto(field(document.body, "Confirm new password"), "new-password-1");
    await act(async () => button(document.body, "Save new password").click());
    const current = field(document.body, "Current password") as HTMLInputElement;
    expect(errorFor(current)).toBe("The current password isn't right.");
    expect(current.value).toBe("wrong-password");
  });

  it("offers to show each password while typing it", () => {
    renderForm();
    const input = field(document.body, "New password") as HTMLInputElement;
    expect(input.type).toBe("password");
    act(() => button(document.body, "Show New password").click());
    expect(input.type).toBe("text");
  });
});

describe("ChangePasswordForm after a forced change", () => {
  it("sends the browser to / so the landing page picks the first screen", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    vi.stubGlobal("fetch", vi.fn(async () => json(200, {})));
    renderForm(true);
    typeInto(field(document.body, "Current password"), "old-password");
    typeInto(field(document.body, "New password"), "new-password-1");
    typeInto(field(document.body, "Confirm new password"), "new-password-1");
    await act(async () => button(document.body, "Save new password").click());
    expect(assign).toHaveBeenCalledWith("/");
  });
});
