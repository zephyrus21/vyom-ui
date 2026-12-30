// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiError, button, field, json, typeInto } from "@/test/dom.tsx";
import { B1, B2, down, held, id, key, makeMe, renderStock, server, settle } from "@/test/stock.tsx";
import type { Reply } from "@/test/products.tsx";
import { useMarks } from "@/lib/attendance.ts";
import type { PermissionKey } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { PersonAttendance } from "@/components/feature/people/PersonAttendance.tsx";
import { Attendance } from "./Attendance.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const today = todayIn("Asia/Kolkata");
const earlier = (days: number) => new Date(Date.parse(today) - days * 86_400_000).toISOString().slice(0, 10);
const month = today.slice(0, 7);
const [RAVI, SUNITA, IMRAN] = [id(50), id(51), id(52)];
const MAIN = { branchId: B1, name: "Main" };
const row = (o: object = {}) => ({
  id: RAVI, name: "Ravi", kind: "monthly", home: MAIN, mark: null, note: "", by: null, markedIn: null, changed: false, mayChange: true, daysOff: { used: "3", paid: "4" }, ...o,
});
const people = () => [row(), row({ id: SUNITA, name: "Sunita", mark: "off", note: "fever", by: "Asha", daysOff: undefined }), row({ id: IMRAN, name: "Imran", kind: "daily", daysOff: undefined })];
const day = (rows: object[] = people(), date = today) => ({ date, people: rows, notMarked: 0 });
const monthPerson = (o: object = {}) => ({
  id: RAVI, name: "Ravi", kind: "monthly", home: MAIN, stretches: [{ from: `${month}-02`, to: null }],
  days: [{ date: `${month}-03`, mark: "half", note: "Left early", by: "Asha", markedIn: null, changed: true }],
  totals: { present: 20, half: 1, off: 2, holiday: 1 }, daysOff: { used: "2.5", paid: "4" }, ...o,
});

let view: ReturnType<typeof renderStock> | null = null;
let sent: ReturnType<typeof server>["sent"] = [];
const branches = [{ id: B1, name: "Main", code: "MN", isOpen: true }, { id: B2, name: "Annex", code: "AN", isOpen: true }];
const owner = () => makeMe({ branches });
const staff = (...permissions: PermissionKey[]) => ({ ...owner(), user: { ...owner().user, role: "Staff" as const, permissions } });

// What a PUT answers: the day with the sent marks in it.
const saved = (init: RequestInit) => {
  const body = JSON.parse(String(init.body)) as { marks: { personId: string; mark: string | null; note: string }[] };
  return json(200, day(people().map((p) => {
    const m = body.marks.find((x) => x.personId === p.id);
    return m ? { ...p, mark: m.mark, note: m.note, by: "Owner Person" } : p;
  })));
};

async function show(routes: Record<string, Reply> = {}, me = owner(), ui = <Attendance />) {
  const api = server({
    "GET /attendance/day": (_, url) => json(200, day(people(), url.searchParams.get("date") ?? today)),
    "GET /attendance/month": json(200, { month, people: [monthPerson()] }),
    [`GET /attendance/person/${RAVI}`]: json(200, { month, person: monthPerson() }),
    "PUT /attendance/day": saved,
    "POST /attendance/fill": json(200, { marked: 2 }),
    "GET /attendance/others": json(200, { people: [{ id: id(53), name: "Meena", home: { branchId: B2, name: "Annex" } }] }),
    ...routes,
  });
  sent = api.sent;
  vi.stubGlobal("fetch", api.fetchMock);
  view = renderStock(ui, me);
  await settle();
}

afterEach(() => {
  view?.unmount();
  view = null;
  useMarks.setState({ saves: {}, done: 0 });
  vi.unstubAllGlobals();
});

const body = () => document.body.textContent!;
const li = (name: string) => [...document.querySelectorAll("li")].find((l) => [...l.querySelectorAll("p, span")].some((e) => !e.closest("[aria-hidden]") && e.textContent!.startsWith(name)))!;
const click = async (e: HTMLElement) => {
  act(() => e.click());
  await settle();
};
const press = (name: string, within: ParentNode = document.body) => click(button(within, name));
const pressed = (name: string) => [...li(name).querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent);
const puts = () => sent.filter((s) => s.method === "PUT");

describe("the day", () => {
  it("shows who is not marked, days off, and marks at one tap without waiting for the others", async () => {
    const first = held();
    let calls = 0;
    await show({ "PUT /attendance/day": (init) => (calls++ === 0 ? first.answer : saved(init)) });
    expect(body()).toContain("1 of 3 marked");
    expect(li("Ravi").textContent).toContain("Days off: 3 of 4 used");
    expect(li("Ravi").textContent).toContain("Not marked yet");
    expect(li("Sunita").textContent).not.toContain("Not marked yet");
    expect(li("Imran").textContent).toContain("daily");
    await press("Present", li("Ravi"));
    expect(pressed("Ravi")).toEqual(["Present"]);
    await press("Half day", li("Imran"));
    expect(pressed("Imran")).toEqual(["Half day"]);
    expect(body()).toContain("Everyone is marked");
    expect(puts().map((p) => p.body)).toEqual([
      { date: today, marks: [{ personId: RAVI, mark: "present", note: "", was: null }] },
      { date: today, marks: [{ personId: IMRAN, mark: "half", note: "", was: null }] },
    ]);
    // A second tap on the same person waits for the first, then says what it replaces.
    await press("Day off", li("Ravi"));
    expect(puts()).toHaveLength(2);
    await first.release(json(200, day([row({ mark: "present", by: "Owner Person" })])));
    await settle();
    expect(puts()[2].body).toEqual({ date: today, marks: [{ personId: RAVI, mark: "off", note: "", was: { mark: "present", note: "" } }] });
    expect(pressed("Ravi")).toEqual(["Day off"]);
  });

  it("clears only by Clear, never by tapping the mark that is set", async () => {
    await show();
    await press("Day off", li("Sunita"));
    expect(puts()).toEqual([]);
    await press("Clear", li("Sunita"));
    expect(puts()[0].body).toEqual({ date: today, marks: [{ personId: SUNITA, mark: null, note: "", was: { mark: "off", note: "fever" } }] });
    expect(pressed("Sunita")).toEqual([]);
    expect(document.activeElement).toBe(button(li("Sunita"), "Present"));
  });

  it("saves a note", async () => {
    await show();
    await press("Change note", li("Sunita"));
    act(() => typeInto(field(li("Sunita"), "Note for Sunita") as HTMLInputElement, "  flu "));
    await press("Save", li("Sunita"));
    expect(puts()[0].body).toEqual({ date: today, marks: [{ personId: SUNITA, mark: "off", note: "flu", was: { mark: "off", note: "fever" } }] });
    expect(li("Sunita").textContent).toContain("flu");
    expect(document.activeElement).toBe(button(li("Sunita"), "Change note"));
  });

  it("says on the row that a save failed, keeps it over a change of day, and sends it again", async () => {
    let fail = true;
    await show({ "PUT /attendance/day": (init) => (fail ? down() : saved(init)) });
    await press("Present", li("Ravi"));
    expect(li("Ravi").textContent).toContain("Not saved");
    expect(pressed("Ravi")).toEqual(["Present"]);
    expect(body()).toContain("1 of 3 marked");
    const leave = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
    await press("Previous day");
    expect(body()).toContain("Not saved: Ravi");
    await press("Show that day");
    fail = false;
    await press("Try again", li("Ravi"));
    expect(puts()).toHaveLength(2);
    expect(puts()[1].body).toEqual(puts()[0].body);
    expect(li("Ravi").textContent).not.toContain("Not saved");
    expect(pressed("Ravi")).toEqual(["Present"]);
  });

  it("shows a mark that someone else changed meanwhile, and does not overwrite it", async () => {
    await show({
      "PUT /attendance/day": json(409, { error: { code: "ATTENDANCE_CHANGED", message: "changed", details: { rows: [row({ mark: "holiday", by: "Asha" })] } } }),
    });
    await press("Present", li("Ravi"));
    expect(pressed("Ravi")).toEqual(["Holiday"]);
    expect(li("Ravi").textContent).toContain("Not saved. Asha changed this meanwhile.");
    expect(puts()).toHaveLength(1);
  });

  it("says how many people Mark the rest marked", async () => {
    await show();
    await press("Mark the rest: Present");
    expect(body()).toContain("2 people marked present.");
    await press("Mark the rest: Shop holiday");
    expect(body()).toContain("2 people marked as on holiday.");
    expect(sent.filter((s) => s.method === "POST").map((s) => s.body)).toEqual([{ date: today, mark: "present" }, { date: today, mark: "holiday" }]);
  });

  it("goes back a day and forward, not beyond today", async () => {
    await show();
    expect(button(document.body, "Next day").getAttribute("aria-disabled")).toBe("true");
    await press("Previous day");
    expect(sent.at(-1)!.path).toContain(`date=${earlier(1)}`);
    await press("Next day");
    await press("Next day");
    expect(sent.filter((s) => s.path.startsWith("/attendance/day")).at(-1)!.path).toContain(`date=${today}`);
  });

  it("adds someone from another branch, asking for the day chosen", async () => {
    await show();
    await press("Previous day");
    await press("Add someone from another branch");
    expect(sent.at(-1)!.path).toContain(`date=${earlier(1)}`);
    await press("Meena, Annex");
    expect(li("Meena").textContent).toContain("of Annex");
    await press("Present", li("Meena"));
    expect(puts()[0].body).toEqual({ date: earlier(1), marks: [{ personId: id(53), mark: "present", note: "", was: null }] });
  });

  it("moves along a person's marks with the arrow keys, saving nothing", async () => {
    await show();
    act(() => button(li("Ravi"), "Present").focus());
    key("ArrowRight");
    expect(document.activeElement).toBe(button(li("Ravi"), "Half day"));
    key("ArrowLeft");
    key("ArrowLeft");
    expect(document.activeElement).toBe(button(li("Ravi"), "Holiday"));
    expect(puts()).toEqual([]);
  });

  it("is read only without attendance.edit, and for a mark this branch may not change", async () => {
    await show({}, staff("attendance.view"));
    for (const name of ["Mark the rest", "Shop holiday", "Add someone from another branch"]) expect(body()).not.toContain(name);
    expect(li("Sunita").querySelector("button")).toBeNull();
    expect(li("Sunita").textContent).toContain("Day off");
    view!.unmount();
    await show({ "GET /attendance/day": json(200, day([row({ mark: "present", mayChange: false })])) });
    expect(li("Ravi").querySelector("button")).toBeNull();
    expect(li("Ravi").textContent).toContain("can't be changed from this branch");
  });
});

describe("the month", () => {
  it("is a second view: a table with totals that scrolls inside itself, and one person's calendar", async () => {
    await show();
    expect(document.querySelector("table")).toBeNull();
    await press("Month");
    const table = document.querySelector("table")!;
    expect(table.parentElement!.className).toContain("overflow-x-auto");
    expect(table.textContent).toContain("Not on the staff");
    expect(table.textContent).toContain("Half day, changed");
    const cells = [...table.querySelectorAll("tbody td")].map((c) => c.textContent);
    expect(cells.slice(-4)).toEqual(["20", "1", "2", "1"]);
    expect(body()).toContain("Days off: 2.5 of 4 used");
    expect([...table.querySelectorAll("thead th")].slice(-4).map((h) => h.textContent)).toEqual(["Present", "Half day", "Day off", "Holiday"]);
    expect(document.querySelector('section[aria-label="Day"]')!.closest("[hidden]")).not.toBeNull();
    await press("Ravi");
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("Left early");
  });

  it("says when someone joined or left in the month, and opens a day from its number", async () => {
    const before = new Date(Date.parse(`${month}-01`) - 86_400_000).toISOString().slice(0, 7);
    const stretches = [{ from: `${before}-05`, to: `${before}-20` }];
    await show({
      "GET /attendance/month": (_, url) => json(200, { month: url.searchParams.get("month"), people: [monthPerson({ stretches, days: [] }), monthPerson({ id: SUNITA, name: "Sunita", stretches: [{ from: "2020-01-01", to: null }], days: [] })] }),
    });
    await press("Month");
    await press("Earlier month");
    const [ravi, sunita] = [...document.querySelectorAll("tbody tr")].map((r) => r.querySelector("th")!.textContent!);
    expect(ravi).toMatch(/Joined 5 .*Left 20 /);
    expect(sunita).not.toMatch(/Joined|Left/);
    await click(document.querySelector<HTMLElement>(`button[data-day="${before}-07"]`)!);
    expect(document.querySelector("table")).toBeNull();
    expect(sent.at(-1)!.path).toContain(`/attendance/day?date=${before}-07`);
    expect(document.activeElement).toBe(button(document.body, "Day"));
    await press("Month"); // the month of the day that was open
    expect(sent.at(-1)!.path).toContain(`month=${before}`);
  });

  it("draws one person's month as a calendar with who marked and what was changed", async () => {
    await show({}, owner(), <PersonAttendance id={RAVI} stamp={0} />);
    expect(document.querySelectorAll('[role="list"][aria-label="Calendar"] > *').length).toBeGreaterThanOrEqual(28);
    expect(body()).toContain("Present 20 · Half days 1 · Days off 2 · Holidays 1");
    expect(body()).toContain("Left early");
    expect(body()).toContain("Marked by Asha");
    expect(body()).toContain("Changed");
  });
});

describe("after the review", () => {
  it("keeps a typed note when the row loses focus, and saves it when the day is changed", async () => {
    await show();
    await press("Change note", li("Sunita"));
    act(() => typeInto(field(li("Sunita"), "Note for Sunita") as HTMLInputElement, "flu"));
    act(() => button(li("Ravi"), "Present").focus());
    expect(field(li("Sunita"), "Note for Sunita").value).toBe("flu");
    expect(puts()).toEqual([]);
    await press("Previous day");
    expect(puts()[0].body).toEqual({ date: today, marks: [{ personId: SUNITA, mark: "off", note: "flu", was: { mark: "off", note: "fever" } }] });
  });

  it("takes a lost save that did arrive as saved, and sends the mark picked after it", async () => {
    let tries = 0;
    await show({
      "PUT /attendance/day": (init) => {
        if (++tries === 1) return down();
        if (tries === 2) return json(409, { error: { code: "ATTENDANCE_CHANGED", message: "changed", details: { rows: [row({ mark: "present", by: "Owner Person" })] } } });
        return saved(init);
      },
    });
    await press("Present", li("Ravi"));
    await press("Half day", li("Ravi"));
    await settle();
    expect(puts()[2].body).toEqual({ date: today, marks: [{ personId: RAVI, mark: "half", note: "", was: { mark: "present", note: "" } }] });
    expect(pressed("Ravi")).toEqual(["Half day"]);
    expect(li("Ravi").textContent).not.toContain("Not saved");
  });
});
