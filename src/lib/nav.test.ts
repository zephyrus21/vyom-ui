import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, PRESET_ROLES, ROLE_PRESETS, type Access } from "@/shared/permissions.ts";
import { navItems, landingPath, fitMenu, menuGroups } from "./nav.ts";

const owner: Access = { role: "Owner", permissions: ALL_PERMISSIONS };
const storekeeper: Access = { role: "Staff", permissions: ROLE_PRESETS.Storekeeper };
const cashier: Access = { role: "Staff", permissions: ROLE_PRESETS.Cashier };

describe("menuGroups", () => {
  const shape = (who: Access) => menuGroups(navItems(who)).map((g) => [g.title, g.items.map((i) => i.key)]);
  it("groups every entry for the Owner", () => {
    expect(shape(owner)).toEqual([
      [null, ["dashboard"]],
      ["Sell", ["billing", "bills", "customers"]],
      ["Goods", ["stock", "consumables", "assets", "purchases"]],
      ["Money", ["cashbook", "expenses", "reports"]],
      [null, ["staff", "settings"]],
    ]);
  });
  it("leaves out empty groups", () => {
    expect(shape({ role: "Staff", permissions: ["credit.receive"] })).toEqual([["Sell", ["customers"]], [null, ["settings"]]]);
  });
  it("loses no entry", () => {
    expect(menuGroups(navItems(owner)).flatMap((g) => g.items)).toHaveLength(navItems(owner).length);
  });
});

describe("navItems", () => {
  it("shows every entry to the Owner", () => {
    expect(navItems(owner).map((item) => item.key)).toEqual(["dashboard", "billing", "bills", "stock", "consumables", "assets", "purchases", "customers", "cashbook", "expenses", "reports", "staff", "settings"]);
  });

  it("shows Stock first, then Settings, to a Storekeeper", () => {
    expect(navItems(storekeeper).map((item) => item.key)).toEqual(["stock", "consumables", "assets", "purchases", "settings"]);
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

describe("the dashboard and reports entries", () => {
  it("puts Dashboard first for dashboard.view, but only the Owner lands there", () => {
    const manager: Access = { role: "Staff", permissions: ["bill.create", "dashboard.view"] };
    expect(navItems(manager).map((item) => item.href)).toEqual(["/dashboard", "/billing", "/settings"]);
    expect(landingPath(manager)).toBe("/billing");
  });

  it.each(["reports.view", "cashbook.reports", "suppliers.reports"] as const)("shows Reports with %s alone, and lands no one there", (key) => {
    expect(navItems({ role: "Staff", permissions: [key] }).map((item) => item.href)).toEqual(["/reports", "/settings"]);
    expect(landingPath({ role: "Staff", permissions: [key] })).toBe("/settings");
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

describe("the staff entry", () => {
  it.each(["attendance.view", "salary.view", "advance.view", "staff.manage"] as const)("shows with %s alone", (key) => {
    expect(navItems({ role: "Staff", permissions: [key] }).map((item) => item.label)).toEqual(["Staff", "Settings"]);
  });

  it("is not there for rights that open none of its tabs", () => {
    expect(navItems({ role: "Staff", permissions: ["attendance.edit", "salary.pay", "advance.approve"] }).map((item) => item.key)).toEqual(["settings"]);
  });
});

describe("fitMenu", () => {
  const items = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `k${i}`, href: `/k${i}`, label: `L${i}` }));
  const sizes = (n: number, room: number) => {
    const menu = fitMenu(items(n), room);
    return [menu.shown.length, menu.more.length];
  };

  it("shows all that fit, else one place less and the rest under More", () => {
    expect([4, 5, 6, 9].map((n) => sizes(n, 5))).toEqual([[4, 0], [5, 0], [4, 2], [4, 5]]);
    expect([4, 8, 9].map((n) => sizes(n, 8))).toEqual([[4, 0], [8, 0], [7, 2]]);
  });

  it("leaves what was in the bar before the dashboard there, as far as there is room, and Reports under More", () => {
    expect(fitMenu(navItems(owner), 8).shown.map((item) => item.key)).toEqual(["dashboard", "billing", "bills", "stock", "consumables", "assets", "purchases"]);
    expect(fitMenu(navItems(owner), 8).more.map((item) => item.key)).toContain("reports");
  });

  it("keeps the order", () => {
    const menu = fitMenu(navItems(owner), 5);
    expect([menu.shown.map((item) => item.key), menu.more.map((item) => item.key)]).toEqual([["dashboard", "billing", "bills", "stock"], ["consumables", "assets", "purchases", "customers", "cashbook", "expenses", "reports", "staff", "settings"]]);
  });
});

describe("landingPath", () => {
  it("lands the Owner on the Dashboard and a Storekeeper on Stock", () => {
    expect(landingPath(owner)).toBe("/dashboard");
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

describe("the consumables entry", () => {
  it("stands after Stock with consumables.view", () => {
    expect(navItems(storekeeper).map((item) => item.key)).toEqual(["stock", "consumables", "assets", "purchases", "settings"]);
    expect(navItems({ role: "Staff", permissions: ["consumables.view"] }).map((item) => item.href)).toEqual(["/consumables", "/settings"]);
  });
  it("is not there without it", () => {
    expect(navItems({ role: "Staff", permissions: ["consumables.issue"] }).map((item) => item.href)).toEqual(["/settings"]);
  });
});

describe("the assets entry", () => {
  it("stands after Consumables with assets.view", () => {
    expect(navItems({ role: "Staff", permissions: ["consumables.view", "assets.view"] }).map((item) => item.href)).toEqual(["/consumables", "/assets", "/settings"]);
    expect(navItems({ role: "Staff", permissions: ["assets.assign"] }).map((item) => item.href)).toEqual(["/settings"]);
  });
});
