// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiError, button, field, json, mount, typeInto } from "@/test/dom.tsx";
import { AdminLoginForm } from "./AdminLoginForm.tsx";

let mounted: ReturnType<typeof mount> | undefined;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubGlobal("location", { ...window.location, assign: vi.fn() });
  fetchMock = vi.fn(async () => json(200, { name: "Asha", email: "admin@example.com" }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const type = (label: string, value: string) => act(() => typeInto(field(mounted!.container, label), value));
const submit = () => act(async () => button(mounted!.container, "Sign in").click());

describe("AdminLoginForm", () => {
  it("tells the admin that signing in here ends any shop session in this browser", () => {
    mounted = mount(<AdminLoginForm />);
    expect(mounted.container.textContent).toMatch(/signing in here ends any shop session in this browser/i);
  });

  it("asks for an email and a password before sending anything", async () => {
    mounted = mount(<AdminLoginForm />);
    await submit();
    expect(mounted.container.textContent).toContain("Enter your email address and password.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says the email or password is wrong, in the admin's terms, and keeps the email", async () => {
    fetchMock.mockImplementation(async () => apiError(401, "BAD_LOGIN", "The user ID or password isn't right."));
    mounted = mount(<AdminLoginForm />);
    type("Email", "admin@example.com");
    type("Password", "wrong-pass");
    await submit();
    expect(mounted.container.querySelector('[role="alert"]')?.textContent).toBe("The email or password isn't right.");
    expect((field(mounted.container, "Email") as HTMLInputElement).value).toBe("admin@example.com");
  });

  it("sends the email and password to the platform login, then opens the admin area", async () => {
    mounted = mount(<AdminLoginForm />);
    type("Email", "admin@example.com");
    type("Password", "Admin-pass-1");
    await submit();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/platform/auth/login");
    expect(JSON.parse(String(init.body))).toEqual({ email: "admin@example.com", password: "Admin-pass-1" });
    expect(window.location.assign).toHaveBeenCalledWith("/admin");
  });

  it("asks the browser to fill the current password, not a new one", () => {
    mounted = mount(<AdminLoginForm />);
    expect((field(mounted.container, "Password") as HTMLInputElement).autocomplete).toBe("current-password");
  });
});
