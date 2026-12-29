// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { B1, B2, id, makeMe, settle, down, choice, scan } from "@/test/stock.tsx";
import { A, apiError, calls, choose, cleanUp, click, detail, dialog, press, row, routes, show, submit, text, today, type, button, names, RAVI, CAT } from "@/test/assets.tsx";
import { Assets } from "./Assets.tsx";

vi.mock("next/navigation", () => import("@/test/navigation.ts"));

beforeEach(() => {
  window.history.pushState(null, "", "/assets");
  // Next's router follows replaceState; the mock follows popstate.
  const real = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, "replaceState").mockImplementation((...a) => {
    real(...a);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
});
afterEach(cleanUp);

const asked = () => calls("GET", "/assets").at(-1)!.path;

describe("the list", () => {
  it("shows the assets and the tiles", async () => {
    await show(<Assets />);
    expect(text()).toContain("A-0007");
    expect(text()).toContain("Delivery scooter");
    expect(text()).toContain("In the shop");
    expect(text()).toContain("₹36,000");
    for (const tile of ["In the shop5", "With people2", "Away for repair1", "Service due3", "Warranty ends soon4"]) expect(names()).toContain(tile);
  });
  it("keeps what a tile filters in the address", async () => {
    await show(<Assets />);
    await press("Service due3");
    expect(window.location.search).toBe("?due=service");
    expect(asked()).toBe("/assets?due=service");
    await press("With people2");
    expect(window.location.search).toBe("?state=person");
    await press("Clear filters");
    expect(window.location.search).toBe("");
  });
  it("shows the chosen figure as pressed, and pressing it again clears the filter", async () => {
    await show(<Assets />);
    await press("In the shop5");
    expect(button(document.body, "In the shop5").getAttribute("aria-pressed")).toBe("true");
    await press("In the shop5");
    expect(button(document.body, "In the shop5").getAttribute("aria-pressed")).toBe("false");
    expect(window.location.search).toBe("");
  });
  it("starts from the address", async () => {
    window.history.pushState(null, "", `/assets?state=repair&category=${CAT}&person=${RAVI}&branch=${B2}&due=away`);
    await show(<Assets />);
    expect(asked()).toBe(`/assets?state=repair&category=${CAT}&person=${RAVI}&branch=${B2}&due=away`);
    expect(calls("GET", "/assets/tiles").at(-1)!.path).toBe(`/assets/tiles?branch=${B2}`);
    expect(names()).toContain("Filters (5)");
  });
  it("opens the asset whose number is scanned", async () => {
    await show(<Assets />);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    act(() => scan("A-0007"));
    await settle();
    expect(asked()).toBe("/assets?search=A-0007");
    expect(dialog().textContent).toContain("Delivery scooter");
    expect(calls("GET", `/assets/${A}`)).toHaveLength(1);
  });
  it("shows the next 50 on demand", async () => {
    await show(<Assets />, { routes: routes(detail(), { "GET /assets": (_i, url) => Response.json(url.searchParams.get("before") ? { assets: [row({ id: id(71), no: 1, name: "Chair" })], next: null } : { assets: [row()], next: 7 }) }) });
    await press("Show more");
    expect(asked()).toBe("/assets?before=7");
    expect(text()).toContain("Chair");
    expect(text()).toContain("Delivery scooter");
  });
  it("shows no price that the API leaves out", async () => {
    await show(<Assets />, { routes: routes(detail(), { "GET /assets": Response.json({ assets: [row({ price: undefined })], next: null }) }) });
    expect(text()).not.toContain("₹");
  });
  it("says so when there is nothing yet", async () => {
    await show(<Assets />, { routes: routes(detail(), { "GET /assets": Response.json({ assets: [], next: null }) }) });
    expect(text()).toContain("No assets to show. Use Add asset to enter one. Those that are gone are under Filters, State.");
  });
});

const made = Response.json({ assets: [{ id: A, no: 8 }] }, { status: 201 });
const bought = Response.json({ purchaseId: id(40), number: "MN/P2627/0001", assets: [{ id: A, no: 8 }, { id: id(72), no: 9 }] }, { status: 201 });
const open = () => press("Add asset");

describe("adding what one already has", () => {
  it("adds 12 alike", async () => {
    await show(<Assets />, { routes: routes(detail(), { "POST /assets": made }) });
    await open();
    await click(choice(dialog(), "We already have it"));
    type("Name", "Chair");
    type("How many alike", "12");
    expect(dialog().textContent).toContain("Makes 12 entries");
    await submit();
    expect(calls("POST", "/assets")[0]!.body).toMatchObject({ name: "Chair", howMany: 12, branchId: expect.any(String), price: null, boughtOn: null, requestKey: expect.any(String) });
  });
  it("names the other asset with that serial number only as far as it is told", async () => {
    const answer = Response.json({ assets: [{ id: A, no: 8 }], serialUsedBy: { no: 3 } }, { status: 201 });
    await show(<Assets />, { routes: routes(detail(), { "POST /assets": answer }) });
    await open();
    await click(choice(dialog(), "We already have it"));
    type("Name", "Chair");
    await submit();
    expect(text()).toContain("That serial number is also on A-0003. Saved anyway.");
    expect(text()).not.toContain("undefined");
  });
  it("asks for a name", async () => {
    await show(<Assets />, { routes: routes(detail(), { "POST /assets": made }) });
    await open();
    await click(choice(dialog(), "We already have it"));
    await submit();
    expect(dialog().textContent).toContain("Enter a name.");
    expect(calls("POST", "/assets")).toHaveLength(0);
  });
  it("is the only way without the right to record a purchase or to see prices", async () => {
    await show(<Assets />, { me: makeMe({ role: "Staff", permissions: ["assets.view", "assets.create"] }) });
    await open();
    expect(dialog().textContent).not.toContain("Bought now");
    expect(dialog().textContent).not.toContain("Price");
  });
});

describe("buying", () => {
  const fill = async () => {
    await open();
    await choose("Supplier", id(60));
    type("Bill number", "88");
    type("Name", "Fridge");
    type("Price of one, with GST", "36000");
    type("GST %", "18");
  };
  it("puts two assets on one bill", async () => {
    await show(<Assets />, { routes: routes(detail(), { "POST /assets/buy": bought }) });
    await fill();
    expect(dialog().textContent).toContain("GST in it ₹5,491.53");
    await press("Add another asset", dialog());
    const second = [...dialog().querySelectorAll("fieldset[data-line]")][1]!;
    const put = async (label: string, value: string) => {
      const { field, typeInto } = await import("@/test/dom.tsx");
      act(() => typeInto(field(second, label) as HTMLInputElement, value));
    };
    await put("Name", "Freezer");
    await put("Price of one, with GST", "20000");
    await submit();
    expect(calls("POST", "/assets/buy")[0]!.body).toMatchObject({
      supplierId: id(60), billNo: "88", billState: "has", billDate: today,
      assets: [{ name: "Fridge", price: "36000.00", gstRate: "18.00", howMany: 1 }, { name: "Freezer", price: "20000.00", gstRate: "0.00", howMany: 1 }],
    });
    expect(calls("POST", "/assets/buy")[0]!.headers["x-branch-id"]).toBeTruthy();
  });
  it("sends the due date and what is paid now", async () => {
    await show(<Assets />, { routes: routes(detail(), { "POST /assets/buy": bought }) });
    await fill();
    type("Due date (optional)", today);
    type("Paid now (optional)", "10000");
    await submit();
    expect(calls("POST", "/assets/buy")[0]!.body).toMatchObject({ dueDate: today, pay: { amount: "10000.00", date: today, parts: [{ way: "cash", accountId: null, amount: "10000.00" }] } });
  });
  it("adds a new supplier by name, and offers the one there is instead", async () => {
    await show(<Assets />, { routes: routes(detail(), { "POST /assets/buy": bought }) });
    await open();
    await choose("Supplier", "new");
    type("New supplier's name", "sharma traders");
    expect(dialog().textContent).toContain("Sharma Traders is a supplier already.");
    await press("Use Sharma Traders", dialog());
    expect(dialog().querySelector<HTMLSelectElement>("#asset-supplierId")!.value).toBe(id(60));
    await choose("Supplier", "new");
    type("New supplier's name", "Gupta Stores");
    type("Bill number", "5");
    type("Name", "Table");
    type("Price of one, with GST", "500");
    await submit();
    expect(calls("POST", "/assets/buy")[0]!.body).toMatchObject({ newSupplier: { name: "Gupta Stores" } });
    expect(calls("POST", "/assets/buy")[0]!.body).not.toHaveProperty("supplierId");
  });
  it("sends the same request again after a lost connection", async () => {
    let tries = 0;
    await show(<Assets />, { routes: routes(detail(), { "POST /assets/buy": () => (++tries === 1 ? down() : bought.clone()) }) });
    await fill();
    await submit();
    expect(dialog().textContent).toContain("may or may not have been saved");
    await press("Try again", dialog());
    const [first, second] = calls("POST", "/assets/buy");
    expect(second!.body).toEqual(first!.body);
  });
  it("asks before a bill number that was used", async () => {
    let tries = 0;
    await show(<Assets />, { routes: routes(detail(), { "POST /assets/buy": () => (++tries === 1 ? apiError(409, "PURCHASE_SAME_BILL", "Bill 88 is entered already.") : bought.clone()) }) });
    await fill();
    await submit();
    await click(choice(dialog(), "It is another bill: save it"));
    await submit();
    expect(calls("POST", "/assets/buy")[1]!.body).toMatchObject({ sameBillAnyway: true });
  });
});

describe("a number, with filters on", () => {
  it("finds its asset whatever they are", async () => {
    window.history.pushState(null, "", `/assets?state=person&due=service&category=${CAT}`);
    await show(<Assets />);
    act(() => scan("A-0007"));
    await settle();
    expect(window.location.search).toBe("?search=A-0007");
    expect(asked()).toBe("/assets?search=A-0007");
    expect(dialog().textContent).toContain("Delivery scooter");
  });
});

describe("We already have it, after several assets were typed", () => {
  it("shows and sends one, keeps the rest, and says so", async () => {
    await show(<Assets />, { routes: routes(detail(), { "POST /assets": made }) });
    await open();
    type("Name", "Fridge");
    await press("Add another asset", dialog());
    await click(choice(dialog(), "We already have it"));
    expect(dialog().querySelectorAll("fieldset[data-line]")).toHaveLength(1);
    expect(dialog().textContent).toContain("Only one can be added this way.");
    await click(choice(dialog(), "Bought now"));
    expect(dialog().querySelectorAll("fieldset[data-line]")).toHaveLength(2);
  });
});

describe("lists of the add dialog that don't load", () => {
  it("suppliers are asked again, with what was typed kept", async () => {
    let shut = true;
    const list = Response.json({ total: 1, items: [{ id: id(60), name: "Sharma Traders", contact: "", phone: "", archived: false }] });
    await show(<Assets />, { routes: routes(detail(), { "GET /suppliers": () => (shut ? down() : list.clone()) }) });
    await open();
    type("Name", "Fridge");
    expect(dialog().textContent).toContain("Suppliers couldn't be loaded.");
    expect(dialog().textContent).not.toContain("Loading");
    shut = false;
    await press("Try again", dialog());
    await choose("Supplier", id(60));
    expect((dialog().querySelector("#asset-assets-0-name") as HTMLInputElement).value).toBe("Fridge");
  });
  it("categories too", async () => {
    const lists = () => Response.json({ categories: [], units: [], reasons: [], assetCategories: [{ id: CAT, name: "Vehicles", assetCount: 1 }] });
    let shut = false;
    await show(<Assets />, { routes: routes(detail(), { "GET /lists": () => (shut ? down() : lists()) }) });
    shut = true;
    await open();
    expect(dialog().textContent).toContain("Categories couldn't be loaded.");
    shut = false;
    await press("Try again", dialog());
    await choose("Category", CAT);
  });
});

describe("closing the add dialog asks", () => {
  it("after only a bill tick", async () => {
    await show(<Assets />);
    await open();
    await click(choice(dialog(), "No bill"));
    await press("Cancel", dialog());
    expect(dialog().textContent).toContain("Close without saving?");
  });
});

describe("buying in a closed branch", () => {
  it("is not offered to staff", async () => {
    const me = makeMe({ role: "Staff", permissions: ["assets.view", "assets.create", "items.cost", "purchases.create", "suppliers.view"], branches: [{ id: B1, name: "Main", code: "MN", isOpen: false }] });
    await show(<Assets />, { me });
    await open();
    expect(dialog().textContent).not.toContain("Bought now");
  });
});

describe("a closed branch in the add dialog", () => {
  it("says why nothing can be bought", async () => {
    const me = makeMe({ role: "Staff", permissions: ["assets.view", "assets.create", "items.cost", "purchases.create", "suppliers.view"], branches: [{ id: B1, name: "Main", code: "MN", isOpen: false }] });
    await show(<Assets />, { me });
    await open();
    expect(dialog().textContent).toContain("Main is closed, so nothing can be bought for it.");
  });
});

describe("a branch in the address, in a shop with one", () => {
  it("shows the filter it counts", async () => {
    window.history.pushState(null, "", `/assets?state=shop&branch=${B1}`);
    await show(<Assets />, { me: makeMe({ branches: [{ id: B1, name: "Main", code: "MN", isOpen: true }] }) });
    expect(names()).toContain("Filters (2)");
    await press("Filters (2)");
    expect(document.querySelector("#assets-branch")).not.toBeNull();
  });
});
