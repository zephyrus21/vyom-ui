// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { B1, B2, id, makeMe, settle, down, choice } from "@/test/stock.tsx";
import { A, apiError, button, calls, choose, cleanUp, click, detail, dialog, here, names, press, RAVI, routes, show, step, submit, text, today, type, type AssetDetail } from "@/test/assets.tsx";
import type { PermissionKey } from "@/shared/permissions.ts";
import { AssetView } from "./AssetView.tsx";

vi.mock("next/navigation", () => import("@/test/navigation.ts"));
afterEach(cleanUp);

const staff = (...permissions: PermissionKey[]) => makeMe({ role: "Staff", permissions: ["assets.view", ...permissions] });
const onChanged = vi.fn();
const open = (one: AssetDetail = detail(), o: { me?: ReturnType<typeof makeMe>; extra?: Parameters<typeof routes>[1]; branch?: string } = {}) =>
  show(<AssetView id={one.id} onClose={() => {}} onChanged={onChanged} onDeleted={() => {}} />, { me: o.me, branch: o.branch, routes: routes(one, o.extra) });
const has = (name: string) => names().includes(name);
const STEP = `POST /assets/${A}/step`;
const none = () => new Response(null, { status: 204 });

describe("buttons", () => {
  it("follow the state", async () => {
    await open();
    for (const b of ["Give", "Send for repair", "Record service", "Out of order", "Lost", "Gone", "Sell"]) expect(has(b)).toBe(true);
    for (const b of ["Take back", "Pass on"]) expect(has(b)).toBe(false);
  });
  it("for one with a person: no way to sell it", async () => {
    await open(detail({ state: "person", personId: RAVI, personName: "Ravi", steps: [step()] }));
    for (const b of ["Take back", "Pass on", "Send for repair"]) expect(has(b)).toBe(true);
    for (const b of ["Give", "Sell", "Gone"]) expect(has(b)).toBe(false);
    expect(text()).toContain("With Ravi since 3 Dec 2026");
  });
  it("follow the rights", async () => {
    await open(detail(), { me: staff("assets.assign") });
    expect(has("Give")).toBe(true);
    for (const b of ["Send for repair", "Record service", "Out of order", "Gone", "Sell", "Edit", "Delete"]) expect(has(b)).toBe(false);
  });
  it("don't bring back what was sold, nor what a cancelled purchase took", async () => {
    await open(detail({ state: "gone", steps: [step({ from: "shop", to: "gone", why: "cancelled", personName: "" })] }));
    expect(has("Bring back")).toBe(false);
  });
});

describe("who has it", () => {
  it("gives with day, condition and note", async () => {
    await open(detail(), { extra: { [STEP]: none } });
    await press("Give");
    await choose("Given to", RAVI);
    await choose("Condition", "worn");
    type("Note (optional)", "one key");
    await submit();
    expect(calls("POST", `/assets/${A}/step`)[0]!.body).toEqual({ requestKey: expect.any(String), version: 3, to: "person", personId: RAVI, onDay: today, condition: "worn", note: "one key" });
    expect(onChanged).toHaveBeenCalled();
  });
  it("takes back and passes on", async () => {
    await open(detail({ state: "person", personId: id(81), personName: "Asha", steps: [step({ personName: "Asha" })] }), { extra: { [STEP]: none } });
    await press("Take back");
    await submit();
    expect(calls("POST", `/assets/${A}/step`)[0]!.body).toMatchObject({ to: "shop", condition: "good" });
    await press("Pass on");
    await choose("Given to", RAVI);
    await submit();
    expect(calls("POST", `/assets/${A}/step`)[1]!.body).toMatchObject({ to: "person", personId: RAVI });
  });
  it("sends the same request again after a lost connection", async () => {
    let tries = 0;
    await open(detail(), { extra: { [STEP]: () => (++tries === 1 ? down() : none()) } });
    await press("Give");
    await choose("Given to", RAVI);
    await submit();
    await press("Try again", dialog());
    const [first, second] = calls("POST", `/assets/${A}/step`);
    expect(second!.body).toEqual(first!.body);
  });
  it("reads it again when it was changed, keeps what was typed and says so", async () => {
    let tries = 0;
    let version = 3;
    await open(detail(), {
      extra: {
        "GET /assets/:id": () => Response.json(detail({ version })),
        [STEP]: () => {
          if (++tries > 1) return none();
          version = 4;
          return apiError(409, "ASSET_CHANGED", "This asset was changed by someone else.");
        },
      },
    });
    await press("Give");
    await choose("Given to", RAVI);
    type("Note (optional)", "one key");
    await submit();
    expect(dialog().textContent).toContain("changed by someone else. It has been read again");
    await submit();
    expect(calls("POST", `/assets/${A}/step`)[1]!.body).toMatchObject({ version: 4, note: "one key", personId: RAVI });
  });
  it("moves it to another branch", async () => {
    await open(detail(), { extra: { [`POST /assets/${A}/branch`]: none } });
    await press("Move to another branch");
    await choose("Branch", B2);
    await submit();
    expect(calls("POST", `/assets/${A}/branch`)[0]!.body).toMatchObject({ branchId: B2, onDay: today, place: "" });
  });
  it("shows the history, newest first", async () => {
    await open(detail({ state: "shop", steps: [step({ onDay: "2026-12-05", from: "person", to: "shop", fromName: "Ravi", personName: "", note: "scratch" }), step()] }));
    const rows = [...document.querySelectorAll('section[aria-label="History"] li')].map((l) => l.textContent);
    expect(rows[0]).toContain("Back from Ravi, in good condition");
    expect(rows[0]).toContain("scratch");
    expect(rows[1]).toContain("Given to Ravi");
  });
});

const job = (o: Partial<AssetDetail["jobs"][number]> = {}): AssetDetail["jobs"][number] => ({ id: id(95), kind: "repair", sentOn: "2026-12-01", backOn: null, doneBy: "Kumar", problem: "brake", done: "", actorName: "Asha", expense: null, ...o });
const away = () => detail({ state: "repair", awaySince: "2026-12-01", jobs: [job()], steps: [step({ onDay: "2026-12-01", to: "repair", personName: "" })] });

describe("repairs and service", () => {
  it("sends for repair", async () => {
    await open(detail(), { extra: { [`POST /assets/${A}/jobs`]: Response.json({ jobId: id(95) }, { status: 201 }) } });
    await press("Send for repair");
    type("Who does it (optional)", "Kumar");
    type("What is wrong (optional)", "brake");
    await submit();
    expect(calls("POST", `/assets/${A}/jobs`)[0]!.body).toMatchObject({ kind: "repair", sentOn: today, doneBy: "Kumar", problem: "brake" });
  });
  it("records it back with cost and next service", async () => {
    await open(away(), {
      extra: {
        [`PATCH /assets/jobs/${id(95)}`]: none,
        [`POST /assets/jobs/${id(95)}/expense`]: Response.json({ jobId: id(95), expenseId: id(96) }, { status: 201 }),
      },
    });
    await press("It's back");
    type("What was done (optional)", "new pads");
    type("Next service (optional)", "2027-06-01");
    type("Cost (optional)", "450");
    await choose("What kind of expense?", id(61));
    await submit();
    expect(calls("PATCH", `/assets/jobs/${id(95)}`)[0]!.body).toMatchObject({ backOn: today, done: "new pads", nextService: "2027-06-01" });
    expect(calls("POST", `/assets/jobs/${id(95)}/expense`)[0]!.body).toMatchObject({ amount: "450.00", categoryId: id(61), payee: "Kumar", pay: { date: today } });
  });
  it("has no cost fields without the right to record expenses", async () => {
    await open(away(), { me: staff("assets.maintain") });
    await press("It's back");
    expect(dialog().textContent).not.toContain("Cost (optional)");
    expect(dialog().textContent).toContain("Someone else can add the cost.");
  });
  it("adds a cost later, in the asset's own branch and drawer", async () => {
    await open(detail({ branchId: B2, branchName: "Annex", jobs: [job({ backOn: "2026-12-02" })] }), {
      extra: { [`POST /assets/jobs/${id(95)}/expense`]: Response.json({ jobId: id(95), expenseId: id(96) }, { status: 201 }) },
    });
    await press("Add the cost");
    expect(dialog().textContent).toContain("Annex");
    type("Cost", "450");
    await choose("What kind of expense?", id(61));
    await submit();
    expect(calls("GET", "/cashbook/here").at(-1)!.headers["x-branch-id"]).toBe(B2);
    expect(calls("POST", `/assets/jobs/${id(95)}/expense`)[0]!.headers["x-branch-id"]).toBe(B2);
  });
  it("shows why when the API wants the asset's branch", async () => {
    const said = "It is in Annex. Switch to that branch to do this.";
    await open(detail(), { extra: { [`POST /assets/${A}/jobs`]: () => apiError(400, "VALIDATION", said) } });
    await press("Send for repair");
    await submit();
    expect(dialog().textContent).toContain(said);
  });
  it("offers no money in a branch one doesn't work in", async () => {
    const me = makeMe({ branches: [{ id: B1, name: "Main", code: "MN", isOpen: true }] });
    await open(detail({ branchId: B2, branchName: "Annex", jobs: [job({ backOn: "2026-12-02" })] }), { me });
    for (const b of ["Sell", "Add the cost", "Record service", "Give"]) expect(has(b)).toBe(false);
  });
  it("lists repairs with costs and the total", async () => {
    await open(detail({ jobs: [job({ backOn: "2026-12-02", done: "new pads", expense: { id: id(96), number: "MN/E2627/0004", state: "paid", amount: "450.00" } })], repairCost: "450.00", totalCost: "36450.00" }));
    expect(text()).toContain("MN/E2627/0004");
    expect(text()).toContain("₹36,450");
  });
});

describe("gone", () => {
  it("is scrapped", async () => {
    await open(detail(), { extra: { [STEP]: none } });
    await press("Gone");
    await choose("Why?", "scrapped");
    await submit();
    expect(calls("POST", `/assets/${A}/step`)[0]!.body).toMatchObject({ to: "gone", why: "scrapped" });
  });
  it("is sold, with amount and account", async () => {
    await open(detail(), { extra: { [`POST /assets/${A}/sell`]: Response.json({ saleId: id(97) }, { status: 201 }), "GET /cashbook/here": Response.json(here({ accounts: [{ id: id(8), name: "HDFC", archived: false }, { id: id(9), name: "SBI", archived: false }] })) } });
    await press("Sell");
    type("Sold for", "5000");
    await click(choice(dialog(), "UPI"));
    await choose("Account", id(9));
    await submit();
    expect(calls("POST", `/assets/${A}/sell`)[0]!.body).toMatchObject({ version: 3, onDay: today, amount: "5000.00", way: "upi", accountId: id(9), buyer: "" });
  });
  it("undoes a sale, asking about the cash when a count covered it", async () => {
    let tries = 0;
    const sold = detail({ state: "gone", steps: [step({ to: "gone", why: "sold", personName: "" })], sale: { id: id(97), onDay: "2026-12-03", buyer: "Meena", way: "cash", accountName: null, amount: "5000.00" } });
    await open(sold, {
      extra: {
        [`POST /assets/sales/${id(97)}/undo`]: () =>
          ++tries === 1 ? Response.json({ error: { code: "CASH_QUESTION", message: "Was the cash handed over now?", details: { lastCountAt: `${today}T05:00:00Z`, branchId: B1, branchName: "Main" } } }, { status: 409 }) : Response.json({ belowZero: false }),
      },
    });
    expect(text()).toContain("Sold to Meena");
    await press("Undo the sale");
    type("Why?", "did not take it");
    await submit();
    await click(choice(dialog(), "No, it was entered wrong"));
    await submit();
    expect(calls("POST", `/assets/sales/${id(97)}/undo`)[1]!.body).toMatchObject({ reason: "did not take it", cashBack: "wrong" });
  });
});

const purchaseRow = {
  id: id(40), number: "MN/P2627/0001", branchId: B1, supplierName: "Sharma Traders", billNo: "88", billState: "has", billDate: "2026-12-01", version: 2, cancelled: false,
  money: { owed: "36000.00", left: "26000.00", dueDate: "2027-01-01", state: "unpaid" }, payments: [],
  assetLines: [{ lineNo: 1, name: "Delivery scooter", howMany: 1, gstRate: "18.00", price: "36000.00", assets: [{ id: A, no: 7 }] }],
};

describe("photos, papers, label and bill", () => {
  const files = [{ no: 1, name: "front", type: "image/webp", size: 10 }, { no: 2, name: "warranty.pdf", type: "application/pdf", size: 20 }];
  it("shows photos and offers a PDF as a download", async () => {
    await open(detail({ files }));
    expect(document.querySelector("img")!.getAttribute("src")).toContain(`/api/assets/${A}/files/1`);
    expect(document.querySelector("a[download]")!.textContent).toContain("warranty.pdf");
  });
  it("only names them without the price right", async () => {
    await open(detail({ files }), { me: staff("assets.edit") });
    expect(text()).toContain("warranty.pdf");
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector("a[download]")).toBeNull();
    expect(names().some((n) => n.startsWith("Remove"))).toBe(false);
  });
  it("adds a PDF", async () => {
    await open(detail(), { extra: { [`PUT /assets/${A}/files/1`]: none } });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const pdf = new File(["%PDF-1.4"], "bill.pdf", { type: "application/pdf" });
    Object.defineProperty(input, "files", { value: [pdf] });
    act(() => void input.dispatchEvent(new Event("change", { bubbles: true })));
    await settle();
    expect(calls("PUT", `/assets/${A}/files/1`)[0]!.path).toContain("name=bill.pdf");
  });
  it("prints a label with the number as a barcode, on the receipt paper", async () => {
    window.print = vi.fn();
    await open();
    await press("Label");
    await press("58 mm", dialog());
    await press("Print", dialog());
    const paper = document.getElementById("print-root")!;
    expect(paper.dataset.paper).toBe("58");
    expect(paper.textContent).toContain("Delivery scooter");
    expect(paper.textContent).toContain("A-0007");
    expect(paper.querySelector("[data-barcode]")).not.toBeNull();
    act(() => void window.dispatchEvent(new Event("pointerdown")));
  });

  const purchase = purchaseRow;
  const bill = { [`GET /purchases/${id(40)}`]: () => Response.json(purchase) };
  it("shows the bill, and corrects its price", async () => {
    await open(detail({ purchaseId: id(40) }), { extra: { ...bill, [`PUT /assets/purchases/${id(40)}`]: () => Response.json(purchase) } });
    expect(text()).toContain("Sharma Traders");
    expect(text()).toContain("₹26,000 left to pay");
    await press("Correct the bill");
    type("Price of one, with GST (Delivery scooter)", "35000");
    await submit();
    expect(calls("PUT", `/assets/purchases/${id(40)}`)[0]!.body).toMatchObject({ version: 2, billNo: "88", billState: "has", billDate: "2026-12-01", lines: [{ lineNo: 1, price: "35000.00", gstRate: "18.00" }] });
  });
  it("cancels the purchase with a reason", async () => {
    await open(detail({ purchaseId: id(40) }), { extra: { ...bill, [`POST /assets/purchases/${id(40)}/cancel`]: () => Response.json(purchase) } });
    await press("Cancel the purchase");
    type("Why?", "sent back");
    await submit();
    expect(calls("POST", `/assets/purchases/${id(40)}/cancel`)[0]!.body).toMatchObject({ version: 2, reason: "sent back" });
  });
});

describe("changing and deleting", () => {
  it("sends only what was changed", async () => {
    await open(detail(), { extra: { [`PATCH /assets/${A}`]: Response.json({}) } });
    await press("Edit");
    type("Name", "Scooter");
    await submit();
    expect(calls("PATCH", `/assets/${A}`)[0]!.body).toEqual({ version: 3, name: "Scooter" });
  });
  it("deletes only what has no history", async () => {
    await open(detail({ steps: [step()] }));
    expect(has("Delete")).toBe(false);
  });
});

const PATCH = `PATCH /assets/jobs/${id(95)}`;
const EXPENSE = `POST /assets/jobs/${id(95)}/expense`;
const saved = () => Response.json({ jobId: id(95), expenseId: id(96) }, { status: 201 });
const backWithCost = async () => {
  await press("It's back");
  type("What was done (optional)", "new pads");
  type("Cost (optional)", "450");
  await choose("What kind of expense?", id(61));
  await submit();
};

describe("back from repair when only the cost fails", () => {
  it("says the return is saved, and sends only the cost again", async () => {
    let tries = 0;
    await open(away(), { extra: { [PATCH]: none, [EXPENSE]: () => (++tries === 1 ? apiError(400, "VALIDATION", "Not that day.") : saved()) } });
    await backWithCost();
    expect(dialog().textContent).toContain("The return is saved. Only the cost is left to save.");
    expect(dialog().textContent).toContain("Not that day.");
    expect(dialog().textContent).not.toContain("Day it came back");
    expect(dialog().textContent).not.toContain("What was done");
    await submit();
    expect(calls("PATCH", `/assets/jobs/${id(95)}`)).toHaveLength(1);
    expect(calls("POST", `/assets/jobs/${id(95)}/expense`)).toHaveLength(2);
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
  });
  it("speaks only of the cost on Cancel", async () => {
    await open(away(), { extra: { [PATCH]: none, [EXPENSE]: () => apiError(400, "VALIDATION", "Not that day.") } });
    await backWithCost();
    await press("Cancel", dialog());
    expect(dialog().textContent).toContain("Close without the cost? The return is saved.");
    expect(dialog().textContent).not.toContain("Your changes will be lost");
  });
  it("sends the same cost again when its answer is lost", async () => {
    let tries = 0;
    await open(away(), { extra: { [PATCH]: none, [EXPENSE]: () => (++tries === 1 ? down() : saved()) } });
    await backWithCost();
    expect(dialog().textContent).toContain("The return is saved.");
    await press("Try again", dialog());
    const [first, second] = calls("POST", `/assets/jobs/${id(95)}/expense`);
    expect(second!.body).toEqual(first!.body);
    expect(calls("PATCH", `/assets/jobs/${id(95)}`)).toHaveLength(1);
  });
});

describe("the day a cost was paid", () => {
  it("is asked, apart from the day of the cost", async () => {
    await open(detail({ jobs: [job({ backOn: "2026-12-02" })] }), { extra: { [EXPENSE]: saved() } });
    await press("Add the cost");
    type("Cost", "450");
    await choose("What kind of expense?", id(61));
    type("Day of the cost", "2026-12-02");
    type("Day it was paid", today);
    await submit();
    expect(calls("POST", `/assets/jobs/${id(95)}/expense`)[0]!.body).toMatchObject({ costDate: "2026-12-02", pay: { date: today } });
  });
  it("shows what is wrong with it", async () => {
    await open(detail({ jobs: [job({ backOn: "2026-12-02" })] }), { extra: { [EXPENSE]: saved() } });
    await press("Add the cost");
    type("Cost", "450");
    await choose("What kind of expense?", id(61));
    type("Day it was paid", "2020-01-01");
    await submit();
    expect(dialog().textContent).toContain("Choose today or a day up to");
    expect(calls("POST", `/assets/jobs/${id(95)}/expense`)).toHaveLength(0);
  });
});

// Fails once, then answers.
const flaky = (answer: () => Response) => {
  let tries = 0;
  return () => (++tries === 1 ? down() : answer());
};

describe("a list that doesn't load", () => {
  it("of people says so, and is asked again with what was typed kept", async () => {
    await open(detail(), { extra: { "GET /assets/people": flaky(() => Response.json({ people: [{ id: RAVI, name: "Ravi" }] })) } });
    await press("Give");
    type("Note (optional)", "one key");
    expect(dialog().textContent).toContain("People couldn't be loaded.");
    await press("Try again", dialog());
    await choose("Given to", RAVI);
    expect(dialog().textContent).not.toContain("couldn't be loaded");
    expect((dialog().querySelector("#step-note") as HTMLInputElement).value).toBe("one key");
  });
  it("of expense categories too", async () => {
    await open(detail(), { extra: { "GET /expense-categories": flaky(() => Response.json({ items: [{ id: id(61), name: "Repairs", archived: false }] })) } });
    await press("Record service");
    type("Cost (optional)", "450");
    expect(dialog().textContent).toContain("Expense categories couldn't be loaded.");
    await press("Try again", dialog());
    await choose("What kind of expense?", id(61));
    expect((dialog().querySelector("#job-cost") as HTMLInputElement).value).toBe("450");
  });
});

describe("an edit of what someone else changed", () => {
  it("names what differs, with its value now", async () => {
    let version = 3;
    await open(detail(), {
      extra: {
        "GET /assets/:id": () => Response.json(detail(version === 3 ? {} : { version, place: "front desk", serial: "" })),
        [`PATCH /assets/${A}`]: () => ((version = 4), apiError(409, "ASSET_CHANGED", "Changed.")),
      },
    });
    await press("Edit");
    type("Name", "Scooter");
    await submit();
    expect(dialog().textContent).toContain("Place is now front desk.");
    expect(dialog().textContent).toContain("Serial number is now empty.");
    expect(dialog().textContent).not.toContain("Name is now");
    // Below the fields, by the message that speaks of it.
    const list = dialog().querySelector('[aria-label="Changed by someone else"]')!;
    expect(list.previousElementSibling).not.toBeNull();
    expect(list.nextElementSibling).toBeNull();
  });
});

const asks = async (change: () => Promise<unknown> | void) => {
  await change();
  await press("Cancel", dialog());
  expect(dialog().textContent).toContain("Close without saving?");
};
describe("closing asks when anything was changed", () => {
  it("the day of a step", async () => {
    await open();
    await press("Give");
    await asks(() => type("Day", "2026-12-20"));
  });
  it("the condition of a step", async () => {
    await open();
    await press("Give");
    await asks(() => choose("Condition", "worn"));
  });
  it("the day of a job", async () => {
    await open();
    await press("Record service");
    await asks(() => type("Day", "2026-12-20"));
  });
  it("the way a sale was paid", async () => {
    await open();
    await press("Sell");
    await asks(() => click(choice(dialog(), "UPI")));
  });
});

describe("focus", () => {
  it("goes back into the view when what opened a dialog is gone", async () => {
    let undone = false;
    const sale = { id: id(97), onDay: "2026-12-03", buyer: "", way: "cash" as const, accountName: null, amount: "5000.00" };
    await open(detail(), {
      extra: {
        "GET /assets/:id": () => Response.json(undone ? detail() : detail({ state: "gone", sale, steps: [step({ to: "gone", why: "sold", personName: "" })] })),
        [`POST /assets/sales/${id(97)}/undo`]: () => ((undone = true), Response.json({ belowZero: false })),
      },
    });
    await press("Undo the sale");
    type("Why?", "wrong");
    await submit();
    expect(dialog().contains(document.activeElement)).toBe(true);
  });
});

const upload = async () => {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  input.focus();
  Object.defineProperty(input, "files", { value: [new File(["%PDF-1.4"], "bill.pdf", { type: "application/pdf" })], configurable: true });
  act(() => void input.dispatchEvent(new Event("change", { bubbles: true })));
  await settle();
  return input;
};

describe("after an upload", () => {
  it.each([
    ["that works", none],
    ["that fails", down],
  ])("%s, the focus stays where it was", async (_, answer) => {
    await open(detail(), { extra: { [`PUT /assets/${A}/files/1`]: () => answer() } });
    const input = await upload();
    expect(input.isConnected).toBe(true);
    expect(document.activeElement).toBe(input);
  });
  it("brings the failure and its Try again into view", async () => {
    const into = vi.fn();
    Element.prototype.scrollIntoView = into;
    await open(detail(), { extra: { [`PUT /assets/${A}/files/1`]: () => down() } });
    await upload();
    expect(into).toHaveBeenCalledWith({ block: "nearest" });
    expect((into.mock.contexts.at(-1) as Element).textContent).toContain("Try again");
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });
  it("takes no other file until the asset has been read again", async () => {
    let reads = 0;
    await open(detail(), { extra: { "GET /assets/:id": () => (++reads === 2 ? down() : Response.json(detail())), [`PUT /assets/${A}/files/1`]: () => down() } });
    const input = await upload();
    expect(input.getAttribute("aria-disabled")).toBe("true");
    await upload();
    expect(calls("PUT", `/assets/${A}/files/1`)).toHaveLength(1);
    // Picking asked for the asset again.
    expect(input.getAttribute("aria-disabled")).toBe("false");
    expect(text()).not.toContain("hasn't been read again yet");
  });
});

describe("focus after what had it has gone", () => {
  it("does not move the page", async () => {
    await open(detail({ files: [{ no: 1, name: "front", type: "image/webp", size: 10 }] }), { extra: { [`DELETE /assets/${A}/files/1`]: none } });
    await press("Remove");
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    await press("Remove", document.querySelector('section[aria-label="Photos and papers"]')!);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(dialog().contains(document.activeElement)).toBe(true);
  });
});

describe("Edit closed after a lost answer", () => {
  it("reads the asset again", async () => {
    await open(detail(), { extra: { [`PATCH /assets/${A}`]: () => down() } });
    await press("Edit");
    type("Name", "Scooter");
    await submit();
    const before = calls("GET", `/assets/${A}`).length;
    await press("Cancel", dialog());
    await press("Close without saving", dialog());
    expect(calls("GET", `/assets/${A}`).length).toBeGreaterThan(before);
  });
});

describe("a closed branch", () => {
  const shut = makeMe({ role: "Staff", permissions: ["assets.view", "assets.maintain", "assets.delete", "assets.assign", "cashbook.entry", "expense.create", "expense.pay", "items.cost"], branches: [{ id: B1, name: "Main", code: "MN", isOpen: false }] });
  it("offers staff nothing the API refuses there", async () => {
    await open(detail({ jobs: [job({ backOn: "2026-12-02" })] }), { me: shut });
    for (const b of ["Sell", "Send for repair", "Record service", "Add the cost"]) expect(has(b)).toBe(false);
    expect(has("Give")).toBe(true);
    expect(text()).toContain("Main is closed.");
  });
  it("still takes a repair back, without its cost", async () => {
    await open(away(), { me: shut });
    await press("It's back");
    expect(dialog().textContent).not.toContain("Cost (optional)");
    expect(dialog().textContent).toContain("The cost can be added once Main is open.");
  });
});

describe("a bill that can't be read again", () => {
  it("stays, with what was typed", async () => {
    let reads = 0;
    await open(detail({ purchaseId: id(40) }), {
      extra: { [`GET /purchases/${id(40)}`]: () => (++reads === 1 ? Response.json(purchaseRow) : down()), [`PUT /assets/purchases/${id(40)}`]: () => apiError(400, "VALIDATION", "No.") },
    });
    await press("Correct the bill");
    type("Price of one, with GST (Delivery scooter)", "35000");
    await submit();
    expect((dialog().querySelector("#bill-price-1") as HTMLInputElement).value).toBe("35000");
  });
});

describe("a sale from an archived branch, with the chosen one closed", () => {
  it("offers staff no undo", async () => {
    const me = makeMe({ role: "Staff", permissions: ["assets.view", "assets.delete", "cashbook.entry"], branches: [{ id: B1, name: "Main", code: "MN", isOpen: false }] });
    const sale = { id: id(97), onDay: "2026-12-03", buyer: "", way: "cash" as const, accountName: null };
    await open(detail({ branchId: B2, branchName: "Old", state: "gone", sale, steps: [step({ to: "gone", why: "sold", personName: "" })] }), { me });
    expect(has("Undo the sale")).toBe(false);
    expect(text()).toContain("Main is closed. Ask the owner to open it to undo this sale.");
  });
});
