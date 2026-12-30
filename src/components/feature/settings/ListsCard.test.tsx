// @vitest-environment jsdom
import { StrictMode, act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiError, button, errorFor, field, json, mount, typeInto } from "@/test/dom.tsx";
import { ListsCard } from "./ListsCard.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const C1 = "11111111-1111-4111-8111-111111111111";
const C2 = "22222222-2222-4222-8222-222222222222";
const U1 = "33333333-3333-4333-8333-333333333333";
const U2 = "44444444-4444-4444-8444-444444444444";
const R1 = "55555555-5555-4555-8555-555555555555";
const R2 = "66666666-6666-4666-8666-666666666666";
const A1 = "88888888-8888-4888-8888-888888888888";
const NEW_ID = "77777777-7777-4777-8777-777777777777";
const SAVED_NOT_LOADED = "Saved, but the list could not be loaded.";
const CHANGED = "Someone else changed this list, so it has been loaded again.";

type Lists = {
  categories: { id: string; name: string; productCount: number }[];
  units: { id: string; name: string; allowsDecimals: boolean; productCount: number }[];
  reasons: { id: string; name: string; isLoss: boolean; isUse: boolean }[];
  assetCategories: { id: string; name: string; assetCount: number }[];
};

const freshLists = (): Lists => ({
  categories: [
    { id: C1, name: "Bread", productCount: 0 },
    { id: C2, name: "Cakes", productCount: 12 },
  ],
  units: [
    { id: U1, name: "pcs", allowsDecimals: false, productCount: 3 },
    { id: U2, name: "kg", allowsDecimals: true, productCount: 0 },
  ],
  reasons: [
    { id: R1, name: "Damaged", isLoss: true, isUse: false },
    { id: R2, name: "Correction", isLoss: false, isUse: false },
  ],
  assetCategories: [{ id: A1, name: "Furniture", assetCount: 2 }],
});

let lists: Lists;
let mounted: ReturnType<typeof mount> | undefined;

beforeEach(() => {
  lists = freshLists();
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

type Call = { url: string; method: string; body: unknown };
// Serves GET /lists from `lists` (read when the answer is made). Other calls go to `reply`, or get a 204.
function serve(reply?: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const call = { url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body as string) : undefined };
    calls.push(call);
    if (call.method === "GET") return json(200, lists);
    if (reply) return reply(call);
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}

// A call that waits until `release` is called, so a test decides when it answers.
function gate() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => (release = resolve));
  return { wait, release };
}

// Lets pending answers reach the screen. Each turn lets one more step of a chain run.
async function settle() {
  for (let turn = 0; turn < 6; turn += 1) await act(async () => {});
}

const renderCard = async () => {
  mounted = mount(<ListsCard />);
  await settle();
};

const alertText = () => document.querySelector('[role="alert"]')?.textContent ?? "";
const statusText = () => document.querySelector('[role="status"]')?.textContent ?? "";
const dialog = () => document.querySelector('[role="dialog"]') as HTMLElement | null;
const dialogButton = (text: string) => button(dialog() as HTMLElement, text);
const isLocked = (el: HTMLElement) => el.getAttribute("aria-disabled") === "true";
const gets = (calls: Call[]) => calls.filter((c) => c.method === "GET").length;

describe("ListsCard display", () => {
  it("shows categories, units and stock-out reasons in their order", async () => {
    serve();
    await renderCard();
    const text = mounted!.container.textContent ?? "";
    expect(text.indexOf("Bread")).toBeLessThan(text.indexOf("Cakes"));
    expect(text.indexOf("pcs")).toBeLessThan(text.indexOf("kg"));
    expect(text.indexOf("Damaged")).toBeLessThan(text.indexOf("Correction"));
  });

  it("shows how many products use a category or unit, and marks a loss reason", async () => {
    serve();
    await renderCard();
    expect(mounted!.container.textContent).toContain("Used by 12 products");
    expect(mounted!.container.textContent).toContain("Used by 3 products");
    expect(mounted!.container.textContent).toContain("Usually a loss");
  });

  it("keeps the button shape on the move buttons", async () => {
    serve();
    await renderCard();
    const up = button(document.body, "Move Bread up");
    expect(up.className).toContain("rounded-control");
    expect(up.className).toContain("min-w-11");
  });

  it("wraps a long name instead of widening the page", async () => {
    lists.categories = [{ id: C1, name: "W".repeat(60), productCount: 0 }];
    serve();
    await renderCard();
    const name = [...document.querySelectorAll("span")].find((span) => span.textContent === "W".repeat(60));
    expect(name?.className).toContain("[overflow-wrap:anywhere]");
    expect(name?.parentElement?.className).toContain("[overflow-wrap:anywhere]");
    expect(name?.closest("li")?.className).toContain("[overflow-wrap:anywhere]");
  });

  it("keeps one status line in the page at all times, not hidden", async () => {
    serve();
    await renderCard();
    const statuses = document.querySelectorAll('[role="status"]');
    expect(statuses).toHaveLength(1);
    expect(statuses[0].className).not.toContain("hidden");
  });

  it("clears the status line when a new action starts", async () => {
    serve();
    await renderCard();
    await act(async () => button(document.body, "Move Bread down").click());
    await settle();
    expect(statusText()).toBe("Moved Bread to position 2 of 2.");
    await act(async () => button(document.body, "Edit Cakes").click());
    await settle();
    expect(statusText()).toBe("");
  });

  it("shows a try again when the list cannot be read at first, and reads it again", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (reads += 1) === 1 ? apiError(500, "INTERNAL", "Something went wrong. Please try again.") : json(200, lists)));
    await renderCard();
    expect(alertText()).toBe("Something went wrong. Please try again.");
    await act(async () => button(document.body, "Try again").click());
    await settle();
    expect(alertText()).toBe("");
    expect(document.body.textContent).toContain("Bread");
  });
});

describe("ListsCard add and rename", () => {
  it("adds a category and shows the list again", async () => {
    const { calls } = serve(() => json(201, { id: NEW_ID }));
    await renderCard();
    await act(async () => button(document.body, "Add category").click());
    typeInto(field(document.body, "Category name"), "Pastries");
    await act(async () => button(document.body, "Save").click());
    await settle();
    expect(calls.find((c) => c.method === "POST")).toEqual({ url: "/api/lists/categories", method: "POST", body: { name: "Pastries" } });
    expect(gets(calls)).toBe(2);
  });

  it("sends a unit's decimals setting when adding", async () => {
    const { calls } = serve(() => json(201, { id: NEW_ID }));
    await renderCard();
    await act(async () => button(document.body, "Add unit").click());
    typeInto(field(document.body, "Unit name"), "m");
    await act(async () => (field(document.body, "Allow decimals, such as 2.5") as HTMLInputElement).click());
    await act(async () => button(document.body, "Save").click());
    await settle();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ name: "m", allowsDecimals: true });
  });

  it("sends the loss flag of a stock-out reason when adding", async () => {
    const { calls } = serve(() => json(201, { id: NEW_ID }));
    await renderCard();
    await act(async () => button(document.body, "Add reason").click());
    typeInto(field(document.body, "Reason name"), "Spoiled");
    await act(async () => (field(document.body, "Usually a loss") as HTMLInputElement).click());
    await act(async () => button(document.body, "Save").click());
    await settle();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ name: "Spoiled", isLoss: true, isUse: false });
  });

  it("does not send a blank name, and says what is missing", async () => {
    const { calls } = serve();
    await renderCard();
    await act(async () => button(document.body, "Add category").click());
    typeInto(field(document.body, "Category name"), "   ");
    await act(async () => button(document.body, "Save").click());
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    expect(errorFor(field(document.body, "Category name"))).toBe("Please enter a category name.");
  });

  it("clears a name error as soon as the name changes", async () => {
    serve();
    await renderCard();
    await act(async () => button(document.body, "Add category").click());
    await act(async () => button(document.body, "Save").click());
    expect(errorFor(field(document.body, "Category name"))).toBe("Please enter a category name.");
    typeInto(field(document.body, "Category name"), "Pies");
    expect(errorFor(field(document.body, "Category name"))).toBeUndefined();
  });

  it("refuses a name already in the list with the API's message, and keeps it", async () => {
    serve(() => apiError(409, "LIST_NAME_TAKEN", "That name is already in this list. Try another."));
    await renderCard();
    await act(async () => button(document.body, "Add category").click());
    typeInto(field(document.body, "Category name"), "Cakes");
    await act(async () => button(document.body, "Save").click());
    await settle();
    expect(field(document.body, "Category name").value).toBe("Cakes");
    expect(dialog()?.textContent).toContain("That name is already in this list. Try another.");
  });

  it("renames through the edit dialog", async () => {
    const { calls } = serve();
    await renderCard();
    await act(async () => button(document.body, "Edit Bread").click());
    await settle();
    typeInto(field(document.body, "Category name"), "Loaves");
    await act(async () => button(document.body, "Save").click());
    await settle();
    expect(calls.find((c) => c.method === "PATCH")).toEqual({ url: `/api/lists/categories/${C1}`, method: "PATCH", body: { name: "Loaves" } });
  });

  it("keeps what was typed when someone else changed the list, and says so in the dialog", async () => {
    const { calls } = serve((call) =>
      call.method === "PATCH" ? apiError(404, "NOT_FOUND", "We couldn't find that. It may have been removed.") : json(200, lists),
    );
    await renderCard();
    await act(async () => button(document.body, "Edit Bread").click());
    await settle();
    typeInto(field(document.body, "Category name"), "Loaves");
    await act(async () => button(document.body, "Save").click());
    await settle();
    expect(field(document.body, "Category name").value).toBe("Loaves");
    expect(dialog()?.textContent).toContain(CHANGED);
    expect(gets(calls)).toBe(3);
  });

  it("fills the edit dialog from the list read when it opens", async () => {
    serve();
    await renderCard();
    lists.categories[0] = { ...lists.categories[0], name: "Rolls" };
    await act(async () => button(document.body, "Edit Bread").click());
    await settle();
    expect(field(document.body, "Category name").value).toBe("Rolls");
  });

  it("keeps what was typed while the read for an open dialog is still running", async () => {
    const hold = gate();
    let reads = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method && init.method !== "GET") return new Response(null, { status: 204 });
        reads += 1;
        const mine = reads;
        if (mine > 1) await hold.wait;
        return json(200, lists);
      }),
    );
    await renderCard();
    await act(async () => button(document.body, "Edit Bread").click());
    typeInto(field(document.body, "Category name"), "Loaves");
    lists.categories[0] = { ...lists.categories[0], name: "Rolls" };
    await act(async () => hold.release());
    await settle();
    expect(field(document.body, "Category name").value).toBe("Loaves");
  });

  it("keeps Save off until the read for an open dialog has succeeded", async () => {
    const hold = gate();
    let reads = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        reads += 1;
        if (reads > 1) await hold.wait;
        return json(200, lists);
      }),
    );
    await renderCard();
    await act(async () => button(document.body, "Edit Bread").click());
    expect(dialogButton("Save").disabled).toBe(true);
    await act(async () => hold.release());
    await settle();
    expect(dialogButton("Save").disabled).toBe(false);
  });

  it("shows a failed read inside the dialog with Try again, keeps Save off, and reads again", async () => {
    let reads = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        reads += 1;
        if (reads === 2) return apiError(500, "INTERNAL", "Something went wrong. Please try again.");
        return json(200, lists);
      }),
    );
    await renderCard();
    await act(async () => button(document.body, "Edit Bread").click());
    await settle();
    expect(dialog()?.textContent).toContain("The latest list could not be loaded.");
    expect(dialogButton("Save").disabled).toBe(true);
    await act(async () => dialogButton("Try again").click());
    await settle();
    expect(dialogButton("Save").disabled).toBe(false);
    expect(dialog()?.textContent).not.toContain("could not be loaded");
  });

  it("does not undo another person's change of a flag when a reason is renamed", async () => {
    const { calls } = serve();
    await renderCard();
    lists.reasons[0] = { ...lists.reasons[0], isLoss: false };
    await act(async () => button(document.body, "Edit Damaged").click());
    await settle();
    typeInto(field(document.body, "Reason name"), "Spoiled");
    await act(async () => button(document.body, "Save").click());
    await settle();
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ name: "Spoiled", isLoss: false, isUse: false });
  });

  it("says the entry was saved but the list could not be loaded, focuses Try again, and loads again", async () => {
    let reads = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "POST") return json(201, { id: NEW_ID });
        if (init?.method && init.method !== "GET") return new Response(null, { status: 204 });
        reads += 1;
        if (reads === 2) return apiError(500, "INTERNAL", "Something went wrong. Please try again.");
        return json(200, lists);
      }),
    );
    await renderCard();
    await act(async () => button(document.body, "Add category").click());
    typeInto(field(document.body, "Category name"), "Pastries");
    await act(async () => button(document.body, "Save").click());
    await settle();
    expect(dialog()).toBeNull();
    expect(alertText()).toBe(SAVED_NOT_LOADED);
    expect(document.activeElement).toBe(button(document.body, "Try again"));
    await act(async () => button(document.body, "Try again").click());
    await settle();
    expect(alertText()).toBe("");
    expect(dialog()).toBeNull();
  });
});

describe("ListsCard units and reasons", () => {
  it("disables Allow decimals for a unit in use, and says why in visible text", async () => {
    serve();
    await renderCard();
    await act(async () => button(document.body, "Edit pcs").click());
    await settle();
    const decimals = field(document.body, "Allow decimals, such as 2.5") as HTMLInputElement;
    expect(decimals.disabled).toBe(true);
    expect(dialog()?.textContent).toContain("3 products use this unit, so this can't change yet.");
  });

  it("lets Allow decimals change for a unit no product uses", async () => {
    serve();
    await renderCard();
    await act(async () => button(document.body, "Edit kg").click());
    await settle();
    expect((field(document.body, "Allow decimals, such as 2.5") as HTMLInputElement).disabled).toBe(false);
  });

  it("offers Usually a loss for a stock-out reason", async () => {
    serve();
    await renderCard();
    await act(async () => button(document.body, "Edit Correction").click());
    await settle();
    expect(field(document.body, "Usually a loss")).toBeTruthy();
  });
});

describe("ListsCard order", () => {
  it("moves an entry down by its button and sends the whole order", async () => {
    const { calls } = serve();
    await renderCard();
    await act(async () => button(document.body, "Move Bread down").click());
    await settle();
    expect(calls.find((c) => c.method === "PUT")).toEqual({ url: "/api/lists/categories/order", method: "PUT", body: { ids: [C2, C1] } });
  });

  it("sends nothing more while a move is running, so quick clicks cannot overtake", async () => {
    const { calls } = serve((call) => (call.method === "PUT" ? new Promise<Response>(() => {}) : json(200, lists)));
    await renderCard();
    await act(async () => button(document.body, "Move Bread down").click());
    await act(async () => button(document.body, "Move Bread down").click());
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1);
  });

  it("sends nothing more from the up button while a move runs either", async () => {
    const { calls } = serve((call) => (call.method === "PUT" ? new Promise<Response>(() => {}) : json(200, lists)));
    await renderCard();
    await act(async () => button(document.body, "Move Cakes up").click());
    await act(async () => button(document.body, "Move Cakes up").click());
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1);
  });

  it("moves focus to the other button when the moved entry reaches the end, and announces its position", async () => {
    serve((call) => {
      if (call.method === "PUT") lists.categories = [lists.categories[1], lists.categories[0]];
      return new Response(null, { status: 204 });
    });
    await renderCard();
    await act(async () => button(document.body, "Move Bread down").click());
    await settle();
    expect(document.activeElement).toBe(button(document.body, "Move Bread up"));
    expect(statusText()).toBe("Moved Bread to position 2 of 2.");
  });

  it("keeps focus on the same button after a move that failed for another reason", async () => {
    serve((call) => (call.method === "PUT" ? apiError(403, "FORBIDDEN", "You don't have permission to do that.") : json(200, lists)));
    await renderCard();
    await act(async () => button(document.body, "Move Bread down").click());
    await settle();
    expect(document.activeElement).toBe(button(document.body, "Move Bread down"));
    expect(alertText()).toBe("You don't have permission to do that.");
  });

  it("reloads the list and says so when the order was refused", async () => {
    const { calls } = serve((call) => (call.method === "PUT" ? apiError(404, "NOT_FOUND", "We couldn't find that. It may have been removed.") : json(200, lists)));
    await renderCard();
    await act(async () => button(document.body, "Move Cakes up").click());
    await settle();
    expect(alertText()).toContain(CHANGED);
    expect(gets(calls)).toBe(2);
  });

  it("reloads the list when the order no longer lists every entry", async () => {
    const { calls } = serve((call) => (call.method === "PUT" ? apiError(400, "VALIDATION", "The order must list every category once.") : json(200, lists)));
    await renderCard();
    await act(async () => button(document.body, "Move Bread down").click());
    await settle();
    expect(alertText()).toContain(CHANGED);
    expect(gets(calls)).toBe(2);
  });

  it("keeps the section busy until the list has been read again after your own add", async () => {
    const hold = gate();
    let reads = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "POST") return json(201, { id: NEW_ID });
        if (init?.method && init.method !== "GET") return new Response(null, { status: 204 });
        reads += 1;
        if (reads > 1) await hold.wait;
        return json(200, lists);
      }),
    );
    await renderCard();
    await act(async () => button(document.body, "Add category").click());
    typeInto(field(document.body, "Category name"), "Pastries");
    await act(async () => button(document.body, "Save").click());
    expect(isLocked(button(document.body, "Move Bread down"))).toBe(true);
    await act(async () => hold.release());
    await settle();
    expect(isLocked(button(document.body, "Move Bread down"))).toBe(false);
  });

  it("does nothing when Edit is pressed during a slow move, and the move goes out once", async () => {
    const hold = gate();
    const { calls } = serve(async (call) => {
      if (call.method === "PUT") {
        await hold.wait;
        lists.categories = [lists.categories[1], lists.categories[0]];
      }
      return new Response(null, { status: 204 });
    });
    await renderCard();
    await act(async () => button(document.body, "Move Bread down").click());
    expect(isLocked(button(document.body, "Edit Cakes"))).toBe(true);
    expect(isLocked(button(document.body, "Delete Cakes"))).toBe(true);
    expect(isLocked(button(document.body, "Add category"))).toBe(true);
    await act(async () => button(document.body, "Edit Cakes").click());
    await act(async () => button(document.body, "Move Bread down").click());
    expect(dialog()).toBeNull();
    expect(gets(calls)).toBe(1);
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1);
    await act(async () => hold.release());
    await settle();
    expect(statusText()).toBe("Moved Bread to position 2 of 2.");
    expect(document.activeElement).toBe(button(document.body, "Move Bread up"));
  });

  it("uses the order read after a failed reload, not the one on screen before", async () => {
    let reads = 0;
    const { calls } = serve((call) => {
      if (call.method === "PUT") lists.categories = [lists.categories[1], lists.categories[0]];
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "PUT") {
          calls.push({ url, method: "PUT", body: JSON.parse(init.body as string) });
          lists.categories = [lists.categories[1], lists.categories[0]];
          return new Response(null, { status: 204 });
        }
        reads += 1;
        if (reads === 2) return apiError(500, "INTERNAL", "Something went wrong. Please try again.");
        return json(200, lists);
      }),
    );
    await renderCard();
    await act(async () => button(document.body, "Move Bread down").click());
    await settle();
    expect(alertText()).toBe(SAVED_NOT_LOADED);
    expect(isLocked(button(document.body, "Move Cakes down"))).toBe(true);
    await act(async () => button(document.body, "Try again").click());
    await settle();
    await act(async () => button(document.body, "Move Cakes down").click());
    await settle();
    const puts = calls.filter((c) => c.method === "PUT");
    expect(puts[1]?.body).toEqual({ ids: [C1, C2] });
  });
});

describe("ListsCard delete", () => {
  it("asks before deleting, and names the action Delete", async () => {
    const { calls } = serve();
    await renderCard();
    await act(async () => button(document.body, "Delete Bread").click());
    expect(dialog()?.textContent).toContain("Delete Bread?");
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await act(async () => dialogButton("Delete").click());
    await settle();
    expect(calls.find((c) => c.method === "DELETE")?.url).toBe(`/api/lists/categories/${C1}`);
  });

  it("says what a category or unit needs before it can go", async () => {
    serve();
    await renderCard();
    await act(async () => button(document.body, "Delete Bread").click());
    expect(dialog()?.textContent).toContain("If any product uses it, change that product first.");
  });

  it("says that past stock records keep a reason", async () => {
    serve();
    await renderCard();
    await act(async () => button(document.body, "Delete Damaged").click());
    expect(dialog()?.textContent).toContain("Past stock records keep this reason.");
  });

  it("says a category or unit in use cannot be deleted, and does not offer to", async () => {
    const { calls } = serve();
    await renderCard();
    await act(async () => button(document.body, "Delete Cakes").click());
    expect(dialog()?.textContent).toContain("12 products use this category, so it can't be deleted. Change those products first.");
    expect(dialog()?.textContent).not.toContain("Delete Cakes?");
    expect([...dialog()!.querySelectorAll("button")].map((b) => b.textContent)).not.toContain("Delete");
    await act(async () => dialogButton("Close").click());
    lists.units = [{ id: U1, name: "pcs", allowsDecimals: false, productCount: 1 }];
    mounted?.unmount();
    await renderCard();
    await act(async () => button(document.body, "Delete pcs").click());
    expect(dialog()?.textContent).toContain("1 product uses this unit, so it can't be deleted. Change that product first.");
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  });

  it("shows the API's message when the category came into use meanwhile", async () => {
    serve((call) => (call.method === "DELETE" ? apiError(409, "IN_USE", "12 products use this category. Change those products first, then try again.") : json(200, lists)));
    await renderCard();
    await act(async () => button(document.body, "Delete Bread").click());
    await act(async () => dialogButton("Delete").click());
    await settle();
    expect(dialog()?.textContent).toContain("12 products use this category. Change those products first, then try again.");
  });

  it("moves focus to the section heading after a confirmed delete", async () => {
    serve();
    await renderCard();
    await act(async () => button(document.body, "Delete Bread").click());
    await act(async () => dialogButton("Delete").click());
    await settle();
    expect(document.activeElement?.id).toBe("heading-categories");
  });

  it("closes the dialog and says so when the category was removed before the delete", async () => {
    const { calls } = serve((call) => (call.method === "DELETE" ? apiError(404, "NOT_FOUND", "We couldn't find that. It may have been removed.") : json(200, lists)));
    await renderCard();
    await act(async () => button(document.body, "Delete Bread").click());
    await act(async () => dialogButton("Delete").click());
    await settle();
    expect(dialog()).toBeNull();
    expect(alertText()).toContain(CHANGED);
    expect(gets(calls)).toBe(2);
  });
});

describe("ListsCard removed by someone else", () => {
  it("shows only the removed message in the dialog, and disables Save", async () => {
    serve();
    await renderCard();
    lists.categories = [lists.categories[1]];
    await act(async () => button(document.body, "Edit Bread").click());
    await settle();
    expect(dialog()?.textContent).toContain("Someone else removed this category. Close this, then add it again if you still need it.");
    expect(dialogButton("Save").disabled).toBe(true);
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(alertText()).toContain("Someone else removed this category.");
  });

  it("names the right list in that message", async () => {
    serve();
    await renderCard();
    lists.reasons = [lists.reasons[1]];
    await act(async () => button(document.body, "Edit Damaged").click());
    await settle();
    expect(dialog()?.textContent).toContain("Someone else removed this reason.");
  });

  it("moves focus to the section heading when that dialog is closed", async () => {
    serve();
    await renderCard();
    lists.categories = [lists.categories[1]];
    await act(async () => button(document.body, "Edit Bread").click());
    await settle();
    await act(async () => button(dialog() as HTMLElement, "Close").click());
    expect(document.activeElement?.id).toBe("heading-categories");
  });
});

const closeButton = () => dialog()?.querySelector('button[aria-label="Close"]') as HTMLButtonElement | null | undefined;
const escape = () => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
const tryAgainIn = () => dialogButton("Try again");
const networkDown = () => Promise.reject(new TypeError("Failed to fetch"));

describe("ListsCard connection lost while saving", () => {
  it("keeps the dialog, what was typed, the error and Try again when the save and the reload both fail", async () => {
    let gets = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") return networkDown();
      if (init?.method && init.method !== "GET") return new Response(null, { status: 204 });
      gets += 1;
      return gets === 1 ? json(200, lists) : networkDown();
    }));
    await renderCard();
    await act(async () => button(document.body, "Add category").click());
    typeInto(field(document.body, "Category name"), "Pastries");
    await act(async () => dialogButton("Save").click());
    await settle();
    expect(dialog()).not.toBeNull();
    expect(field(document.body, "Category name").value).toBe("Pastries");
    expect(dialog()?.textContent).toContain("The latest list could not be loaded.");
    expect(tryAgainIn()).toBeTruthy();
    expect(closeButton()?.disabled).toBe(false);
    expect(dialogButton("Save").disabled).toBe(true);
  });

  it("lets Escape close that dialog once the requests have ended, and then keeps the card locked with its own Try again", async () => {
    let gets = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") return networkDown();
      if (init?.method && init.method !== "GET") return new Response(null, { status: 204 });
      gets += 1;
      return gets === 1 ? json(200, lists) : networkDown();
    }));
    await renderCard();
    await act(async () => button(document.body, "Add category").click());
    typeInto(field(document.body, "Category name"), "Pastries");
    await act(async () => dialogButton("Save").click());
    await settle();
    await act(async () => escape());
    await settle();
    expect(dialog()).toBeNull();
    expect(isLocked(button(document.body, "Move Bread down"))).toBe(true);
    expect(document.querySelector("section")?.getAttribute("aria-busy")).toBe("true");
    expect(button(document.body, "Try again")).toBeTruthy();
  });

  it("keeps the delete dialog open with Try again when the delete and the reload both fail, and Cancel works", async () => {
    let gets = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return networkDown();
      if (init?.method && init.method !== "GET") return new Response(null, { status: 204 });
      gets += 1;
      return gets === 1 ? json(200, lists) : networkDown();
    }));
    await renderCard();
    await act(async () => button(document.body, "Delete Bread").click());
    await act(async () => dialogButton("Delete").click());
    await settle();
    expect(dialog()?.textContent).toContain("Delete Bread?");
    expect(tryAgainIn()).toBeTruthy();
    expect(dialogButton("Cancel").disabled).toBe(false);
    await act(async () => dialogButton("Cancel").click());
    expect(dialog()).toBeNull();
  });

  it("closes with Added when Try again finds the name already in the list (the save landed, the answer was lost)", async () => {
    let gets = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        lists.categories.push({ id: "n-landed", name: "Pastries", productCount: 0 });
        return networkDown();
      }
      if (init?.method && init.method !== "GET") return new Response(null, { status: 204 });
      gets += 1;
      return gets === 2 ? networkDown() : json(200, lists);
    }));
    await renderCard();
    await act(async () => button(document.body, "Add category").click());
    typeInto(field(document.body, "Category name"), "Pastries");
    await act(async () => dialogButton("Save").click());
    await settle();
    await act(async () => tryAgainIn().click());
    await settle();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(button(document.body, "Add category"));
    expect(alertText()).toBe("");
    expect(isLocked(button(document.body, "Move Bread down"))).toBe(false);
  });

  it("stays in the dialog and shows the error when Try again finds the save did not land", async () => {
    let gets = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") return networkDown();
      if (init?.method && init.method !== "GET") return new Response(null, { status: 204 });
      gets += 1;
      return gets === 2 ? networkDown() : json(200, lists);
    }));
    await renderCard();
    await act(async () => button(document.body, "Add category").click());
    typeInto(field(document.body, "Category name"), "Pastries");
    await act(async () => dialogButton("Save").click());
    await settle();
    await act(async () => tryAgainIn().click());
    await settle();
    expect(dialog()).not.toBeNull();
    expect(field(document.body, "Category name").value).toBe("Pastries");
    expect(dialogButton("Save").disabled).toBe(false);
    expect(document.activeElement).toBe(field(document.body, "Category name"));
  });

  it("removes both messages for a removed entry: only the removed message shows after a refused save", async () => {
    serve((call) => (call.method === "PATCH" ? apiError(404, "NOT_FOUND", "We couldn't find that. It may have been removed.") : json(200, lists)));
    await renderCard();
    await act(async () => button(document.body, "Edit Bread").click());
    await settle();
    lists.categories = [lists.categories[1]];
    typeInto(field(document.body, "Category name"), "Loaves");
    await act(async () => dialogButton("Save").click());
    await settle();
    expect(dialog()?.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(dialog()?.textContent).toContain("Someone else removed this category.");
  });

  it("does not send a second save once the entry is gone, even when submitted with Enter", async () => {
    const { calls } = serve((call) => (call.method === "PATCH" ? apiError(404, "NOT_FOUND", "We couldn't find that. It may have been removed.") : json(200, lists)));
    await renderCard();
    await act(async () => button(document.body, "Edit Bread").click());
    await settle();
    lists.categories = [lists.categories[1]];
    typeInto(field(document.body, "Category name"), "Loaves");
    await act(async () => dialogButton("Save").click());
    await settle();
    expect(dialog()?.textContent).toContain("Someone else removed this category.");
    await act(async () => (dialog()?.querySelector("form") as HTMLFormElement).requestSubmit());
    await settle();
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1);
  });

  it("sends nothing from Enter while the list is still being read", async () => {
    const hold = gate();
    let reads = 0;
    const { calls } = serve();
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method && init.method !== "GET") return new Response(null, { status: 204 });
      reads += 1;
      if (reads > 1) await hold.wait;
      return json(200, lists);
    }));
    await renderCard();
    await act(async () => button(document.body, "Edit Bread").click());
    typeInto(field(document.body, "Category name"), "Loaves");
    await act(async () => (dialog()?.querySelector("form") as HTMLFormElement).requestSubmit());
    await act(async () => hold.release());
    await settle();
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });
});

describe("ListsCard lock and focus", () => {
  it("keeps the card locked when the reload after a move fails", async () => {
    let gets = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method && init.method !== "GET") return new Response(null, { status: 204 });
      gets += 1;
      return gets === 1 ? json(200, lists) : networkDown();
    }));
    await renderCard();
    await act(async () => button(document.body, "Move Bread down").click());
    await settle();
    expect(document.querySelector("section")?.getAttribute("aria-busy")).toBe("true");
    expect(isLocked(button(document.body, "Move Cakes down"))).toBe(true);
  });

  it("keeps the card locked when the first read of an open Edit dialog fails", async () => {
    let gets = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      gets += 1;
      return gets === 1 ? json(200, lists) : networkDown();
    }));
    await renderCard();
    await act(async () => button(document.body, "Edit Bread").click());
    await settle();
    expect(document.querySelector("section")?.getAttribute("aria-busy")).toBe("true");
    expect(dialogButton("Save").disabled).toBe(true);
  });

  it("keeps the card locked when its own Try again fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => networkDown()));
    await renderCard();
    await act(async () => button(document.body, "Try again").click());
    await settle();
    expect(document.querySelector("section")?.getAttribute("aria-busy")).toBe("true");
    expect(button(document.body, "Try again")).toBeTruthy();
  });

  it("Add does nothing while a move holds the card", async () => {
    const hold = gate();
    serve(async (call) => {
      if (call.method === "PUT") await hold.wait;
      return new Response(null, { status: 204 });
    });
    await renderCard();
    await act(async () => button(document.body, "Move Bread down").click());
    await act(async () => button(document.body, "Add category").click());
    expect(dialog()).toBeNull();
    await act(async () => hold.release());
    await settle();
  });

  it("Delete does nothing while a move holds the card", async () => {
    const hold = gate();
    serve(async (call) => {
      if (call.method === "PUT") await hold.wait;
      return new Response(null, { status: 204 });
    });
    await renderCard();
    await act(async () => button(document.body, "Move Bread down").click());
    await act(async () => button(document.body, "Delete Cakes").click());
    expect(dialog()).toBeNull();
    await act(async () => hold.release());
    await settle();
  });

  it("Close is available after a failed Edit read, and leaves the card locked with its own Try again focused", async () => {
    let gets = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      gets += 1;
      return gets === 1 ? json(200, lists) : networkDown();
    }));
    await renderCard();
    await act(async () => button(document.body, "Edit Bread").click());
    await settle();
    expect(closeButton()?.disabled).toBe(false);
    await act(async () => closeButton()?.click());
    await settle();
    expect(dialog()).toBeNull();
    expect(document.querySelector("section")?.getAttribute("aria-busy")).toBe("true");
    expect(document.activeElement).toBe(button(document.body, "Try again"));
  });

  it("after Try again inside a failed Edit read works, focus goes to the name field", async () => {
    let gets = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      gets += 1;
      return gets === 2 ? networkDown() : json(200, lists);
    }));
    await renderCard();
    await act(async () => button(document.body, "Edit Bread").click());
    await settle();
    await act(async () => tryAgainIn().focus());
    await act(async () => tryAgainIn().click());
    await settle();
    expect(dialogButton("Save").disabled).toBe(false);
    expect(document.activeElement).toBe(field(document.body, "Category name"));
  });

  it("focuses the Edit button that opened the dialog after a normal close", async () => {
    serve();
    await renderCard();
    await act(async () => button(document.body, "Edit Bread").click());
    await settle();
    await act(async () => closeButton()?.click());
    await settle();
    expect(document.activeElement).toBe(button(document.body, "Edit Bread"));
  });

  it("focuses the Add button after a saved add", async () => {
    serve(() => json(201, { id: NEW_ID }));
    await renderCard();
    await act(async () => button(document.body, "Add category").click());
    typeInto(field(document.body, "Category name"), "Pastries");
    await act(async () => dialogButton("Save").click());
    await settle();
    expect(document.activeElement).toBe(button(document.body, "Add category"));
  });

  it("focuses the heading after a delete, since the button is gone", async () => {
    serve();
    await renderCard();
    await act(async () => button(document.body, "Delete Bread").click());
    await act(async () => dialogButton("Delete").click());
    await settle();
    expect(document.activeElement?.id).toBe("heading-categories");
  });

  it("shows Working… only when an action takes longer than half a second", async () => {
    vi.useFakeTimers();
    try {
      const hold = gate();
      serve(async (call) => {
        if (call.method === "PUT") await hold.wait;
        return new Response(null, { status: 204 });
      });
      await renderCard();
      await act(async () => button(document.body, "Move Bread down").click());
      await act(async () => vi.advanceTimersByTime(100));
      expect(statusText()).toBe("");
      await act(async () => vi.advanceTimersByTime(600));
      expect(statusText()).toBe("Working…");
      await act(async () => hold.release());
      await act(async () => {
        await vi.runOnlyPendingTimersAsync();
      });
      expect(statusText()).not.toBe("Working…");
    } finally {
      vi.useRealTimers();
    }
  });

  it("fades locked buttons only after a delay, so quick actions do not blink", async () => {
    serve();
    await renderCard();
    expect(button(document.body, "Move Bread down").className).toContain("delay-200");
  });
});

describe("ListsCard superseded reads (React StrictMode mounts twice)", () => {
  it("does not write an older read's list to the screen", async () => {
    const hold = gate();
    const old = freshLists();
    old.categories = [{ id: C1, name: "Stale", productCount: 0 }];
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      n += 1;
      if (n === 1) {
        await hold.wait;
        return json(200, old);
      }
      return json(200, lists);
    }));
    mounted = mount(<StrictMode><ListsCard /></StrictMode>);
    await settle();
    await act(async () => hold.release());
    await settle();
    expect(mounted.container.textContent).toContain("Bread");
    expect(mounted.container.textContent).not.toContain("Stale");
  });

  it("reports a good older read only once the newest read has answered", async () => {
    const first = gate();
    const second = gate();
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      n += 1;
      if (n === 1) {
        await first.wait;
        return json(200, lists);
      }
      await second.wait;
      return networkDown();
    }));
    mounted = mount(<StrictMode><ListsCard /></StrictMode>);
    await settle();
    await act(async () => first.release());
    await settle();
    expect(document.querySelector("section")?.getAttribute("aria-busy")).toBe("true");
    await act(async () => second.release());
    await settle();
    expect(document.querySelector("section")?.getAttribute("aria-busy")).toBe("true");
  });

  it("reports a failed older read only once the newest read has answered", async () => {
    const first = gate();
    const second = gate();
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      n += 1;
      if (n === 1) {
        await first.wait;
        return networkDown();
      }
      await second.wait;
      return json(200, lists);
    }));
    mounted = mount(<StrictMode><ListsCard /></StrictMode>);
    await settle();
    await act(async () => first.release());
    await settle();
    expect(document.querySelector("section")?.getAttribute("aria-busy")).toBe("true");
    await act(async () => second.release());
    await settle();
    expect(document.querySelector("section")?.getAttribute("aria-busy")).toBeNull();
  });
});

describe("ListsCard closing during a read", () => {
  it("lets the Edit dialog close while its read runs; the card unlocks when the read answers", async () => {
    const hold = gate();
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      n += 1;
      if (n > 1) await hold.wait;
      return json(200, lists);
    }));
    await renderCard();
    await act(async () => button(document.body, "Edit Bread").click());
    await settle();
    expect(closeButton()?.disabled).toBe(false);
    await act(async () => closeButton()?.click());
    expect(dialog()).toBeNull();
    expect(document.querySelector("section")?.getAttribute("aria-busy")).toBe("true");
    await act(async () => hold.release());
    await settle();
    expect(document.querySelector("section")?.getAttribute("aria-busy")).toBeNull();
    expect(dialog()).toBeNull();
  });
});

describe("ListsCard delete that may have landed", () => {
  it("closes with the removed message when Try again inside finds the entry gone", async () => {
    let gets = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        lists.categories = lists.categories.filter((entry) => entry.id !== C1);
        return networkDown();
      }
      if (init?.method && init.method !== "GET") return new Response(null, { status: 204 });
      gets += 1;
      return gets === 2 ? networkDown() : json(200, lists);
    }));
    await renderCard();
    await act(async () => button(document.body, "Delete Bread").click());
    await act(async () => dialogButton("Delete").click());
    await settle();
    await act(async () => dialogButton("Try again").click());
    await settle();
    expect(dialog()).toBeNull();
    expect(document.activeElement?.id).toBe("heading-categories");
    expect(document.querySelector("section")?.getAttribute("aria-busy")).toBeNull();
  });
});

describe("ListsCard delete that did not land", () => {
  it("keeps the delete dialog when Try again inside finds the entry still there", async () => {
    let gets = 0;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return networkDown();
      if (init?.method && init.method !== "GET") return new Response(null, { status: 204 });
      gets += 1;
      return gets === 2 ? networkDown() : json(200, lists);
    }));
    await renderCard();
    await act(async () => button(document.body, "Delete Bread").click());
    await act(async () => dialogButton("Delete").click());
    await settle();
    await act(async () => dialogButton("Try again").click());
    await settle();
    expect(dialog()?.textContent).toContain("Delete Bread?");
    expect(dialogButton("Delete").disabled).toBe(false);
    expect(document.querySelector("section")?.getAttribute("aria-busy")).toBeNull();
  });
});

describe("ListsCard reason kinds and asset categories", () => {
  it("saves a reason as used in the shop, and marks it in the list", async () => {
    lists.reasons = [{ id: R1, name: "Used in the shop", isLoss: false, isUse: true }];
    const { calls } = serve();
    await renderCard();
    expect(mounted!.container.querySelector("#heading-reasons")!.parentElement!.parentElement!.textContent).toContain("Used in the shop");
    await act(async () => button(document.body, "Add reason").click());
    typeInto(field(document.body, "Reason name") as HTMLInputElement, "Own tea");
    for (const kind of ["Usually a loss", "Used in the shop", "Not counted"]) expect(field(dialog()!, kind)).toBeTruthy();
    await act(async () => (field(dialog()!, "Used in the shop") as HTMLInputElement).click());
    await act(async () => dialogButton("Save").click());
    await settle();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ name: "Own tea", isLoss: false, isUse: true });
  });

  it("shows the asset categories, and doesn't delete one in use", async () => {
    const { calls } = serve();
    await renderCard();
    expect(mounted!.container.textContent).toContain("Asset categories");
    expect(mounted!.container.textContent).toContain("Used by 2 assets");
    await act(async () => button(document.body, "Delete Furniture").click());
    expect(dialog()!.textContent).toContain("2 assets use this asset category");
    await act(async () => dialogButton("Close").click());
    await act(async () => button(document.body, "Add asset category").click());
    typeInto(field(document.body, "Category name") as HTMLInputElement, "Lab");
    await act(async () => dialogButton("Save").click());
    await settle();
    expect(calls.find((c) => c.method === "POST")?.url).toContain("/lists/asset-categories");
  });
});
