// @vitest-environment jsdom
import { act, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { button, field, mount, typeInto } from "@/test/dom.tsx";
import { PeriodPicker, periodOf, type Period } from "./PeriodPicker.tsx";

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

const changed = vi.fn();
function Held() {
  const [value, setValue] = useState<Period>(periodOf("today", "2026-12-28"));
  return <PeriodPicker value={value} today="2026-12-28" onChange={(next) => (changed(next), setValue(next))} />;
}
const press = (name: string) => act(() => button(document.body, name).click());

describe("PeriodPicker", () => {
  it("gives the dates of today, the last seven days and this month", () => {
    mounted = mount(<Held />);
    press("7 days");
    expect(changed).toHaveBeenLastCalledWith({ kind: "week", from: "2026-12-22", to: "2026-12-28" });
    press("Month");
    expect(changed).toHaveBeenLastCalledWith({ kind: "month", from: "2026-12-01", to: "2026-12-28" });
  });

  it("takes other dates only when they are in order and within 366 days", () => {
    mounted = mount(<Held />);
    press("Other");
    changed.mockClear();
    const type = (label: string, value: string) => act(() => typeInto(field(document.body, label) as HTMLInputElement, value));
    type("From", "2025-12-27"); // 367 days to the 28th of December 2026
    expect(changed).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')!.textContent).toBe("Choose 366 days or fewer.");
    type("From", "2025-12-28");
    expect(changed).toHaveBeenLastCalledWith({ kind: "other", from: "2025-12-28", to: "2026-12-28" });
    changed.mockClear();
    type("To", "2025-01-01");
    expect(changed).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')!.textContent).toBe("The first day is after the last one.");
  });
});
