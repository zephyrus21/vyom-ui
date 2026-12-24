// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_CART } from "@/lib/cart.ts";
import { heldBills } from "@/lib/held-bills.ts";
import { B1, button, field, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import { LoginForm } from "./LoginForm.tsx";

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

const here = { shopId: makeMe().shop.id, branchId: B1 };
const signIn = async (assign: () => void = vi.fn()) => {
  vi.stubGlobal("location", { ...window.location, assign });
  vi.stubGlobal("fetch", vi.fn(async () => json(200, makeMe())));
  mounted?.unmount();
  mounted = mount(<LoginForm slug="bakers" />);
  typeInto(field(document.body, "User ID"), "owner");
  typeInto(field(document.body, "Password"), "Owner-pass-1");
  await act(async () => button(document.body, "Sign in").click());
};
const withCustomer = () => {
  const customer = { phone: "9999999999", name: "Bharat", gstin: "", placeOfSupply: "", address: "" };
  const body = { requestKey: "k", payments: {}, customer: { phone: "9999999999", name: "Bharat" } };
  heldBills.hold(here, { ...EMPTY_CART, customer });
  heldBills.saveCurrent(here, { ...EMPTY_CART, customer, pending: { body: body as never, at: 1, userId: "u", userName: "Ravi" } });
};
const stored = () => JSON.stringify(localStorage);

describe("another person on the device", () => {
  beforeEach(() => localStorage.clear());

  it("clears the customers of held bills when someone else signs in, before the page loads", async () => {
    await signIn();
    localStorage.setItem("vyom-last-user", "someone-else");
    withCustomer();
    let atLoad = "";
    await signIn(() => (atLoad = stored()));
    expect(atLoad).toContain("vyom-last-user");
    expect(atLoad).not.toMatch(/Bharat|9999999999/);
    expect(localStorage.getItem("vyom-last-user")).toBe(makeMe().user.id);
  });

  it("clears them when nobody is known to have signed in last", async () => {
    withCustomer();
    await signIn();
    expect(stored()).not.toMatch(/Bharat|9999999999/);
  });

  it("changes nothing for the same person, so an unanswered payment can be repeated", async () => {
    await signIn();
    withCustomer();
    const before = localStorage.getItem(`vyom-bill:v1:${here.shopId}:${here.branchId}`);
    await signIn();
    expect(localStorage.getItem(`vyom-bill:v1:${here.shopId}:${here.branchId}`)).toBe(before);
  });
});

describe("LoginForm", () => {
  it("sends the browser to / after a good sign-in, so the landing page picks the first screen", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    vi.stubGlobal("fetch", vi.fn(async () => json(200, makeMe())));
    mounted = mount(<LoginForm slug="bakers" />);
    typeInto(field(document.body, "User ID"), "owner");
    typeInto(field(document.body, "Password"), "Owner-pass-1");
    await act(async () => button(document.body, "Sign in").click());
    expect(assign).toHaveBeenCalledWith("/");
  });
});
