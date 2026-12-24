import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, PRESET_ROLES, ROLE_PRESETS, type Access } from "@/shared/permissions.ts";
import { navItems, landingPath, phoneMenu } from "./nav.ts";

const owner: Access = { role: "Owner", permissions: ALL_PERMISSIONS };
const storekeeper: Access = { role: "Staff", permissions: ROLE_PRESETS.Storekeeper };
const cashier: Access = { role: "Staff", permissions: ROLE_PRESETS.Cashier };

describe("navItems", () => {
  it("shows every entry to the Owner", () => {
    expect(navItems(owner).map((item) => item.key)).toEqual(["billing", "bills", "stock", "customers", "cashbook", "expenses", "settings"]);
  });

  it("shows Stock first, then Settings, to a Storekeeper", () => {
    expect(navItems(storekeeper).map((item) => item.key)).toEqual(["stock", "settings"]);
  });

  it("shows Billing, Bills and Customers, but no Stock, to a Cashier", () => {
    expect(navItems(cashier).map((item) => item.key)).toEqual(["billing", "bills", "customers", "cashbook", "expenses", "settings"]);
  });

  it("shows Bills only with bill.history", () => {
    expect(navItems({ role: "Staff", permissions: ["bill.history"] }).map((item) => item.href)).toEqual(["/bills", "/settings"]);
  });

  it("lands someone with stock and customers, but no billing, on Stock", () => {
    expect(landingPath({ role: "Staff", permissions: ["customers.view", "stock.view"] })).toBe("/stock");
  });

  it.each(["customers.view", "credit.receive"] as const)("shows Customers with %s alone", (key) => {
    expect(navItems({ role: "Staff", permissions: [key] }).map((item) => item.href)).toEqual(["/customers", "/settings"]);
  });
});

describe("the cash book entry", () => {
  it.each(["cashbook.view", "cashbook.entry", "cashbook.close", "cashbook.bank"] as const)("shows with %s alone", (key) => {
    expect(navItems({ role: "Staff", permissions: [key] }).map((item) => item.href)).toEqual(["/cashbook", "/settings"]);
  });
});

describe("the expenses entry", () => {
  it.each(["expense.view", "expense.create", "expense.pay", "expense.cancel"] as const)("shows with %s alone", (key) => {
    expect(navItems({ role: "Staff", permissions: [key] }).map((item) => item.href)).toEqual(["/expenses", "/settings"]);
  });
});

describe("phoneMenu", () => {
  const keys = (who: Access) => {
    const menu = phoneMenu(navItems(who));
    return [menu.shown.map((item) => item.key), menu.more.map((item) => item.key)];
  };

  it("keeps the first four and puts the rest under More", () => {
    expect(keys(owner)).toEqual([["billing", "bills", "stock", "customers"], ["cashbook", "expenses", "settings"]]);
  });

  it("shows five or fewer as they are", () => {
    expect(keys({ role: "Staff", permissions: ["bill.create", "bill.history", "stock.view", "customers.view"] })).toEqual([["billing", "bills", "stock", "customers", "settings"], []]);
  });
});

describe("landingPath", () => {
  it("lands the Owner on Billing and a Storekeeper on Stock", () => {
    expect(landingPath(owner)).toBe("/billing");
    expect(landingPath(storekeeper)).toBe("/stock");
  });

  it("lands a Cashier on Billing", () => {
    expect(landingPath(cashier)).toBe("/billing");
  });

  it("lands someone with no permissions on Settings", () => {
    expect(landingPath({ role: "Staff", permissions: [] })).toBe("/settings");
  });

  it("only ever points at a page that is in the menu, for every preset", () => {
    for (const role of PRESET_ROLES) {
      const who: Access = { role: "Staff", permissions: ROLE_PRESETS[role] };
      expect(navItems(who).map((item) => item.href)).toContain(landingPath(who));
    }
  });
});
