// @vitest-environment jsdom
import { act, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { useHere } from "@/lib/cashbook.ts";
import { apiError, button, field, json, makeMe, mount } from "@/test/dom.tsx";
import { CashQuestion } from "./CashQuestion.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});
const render = (ui: React.ReactNode) => (mounted = mount(<SessionProvider me={makeMe()}>{ui}</SessionProvider>));

describe("CashQuestion", () => {
  it("asks when late cash moved, naming the count", () => {
    const onChange = vi.fn();
    render(<CashQuestion kind="late" lastCountAt="2026-01-01T15:30:00Z" value="now" onChange={onChange} />);
    expect(document.body.textContent).toContain("When did the cash move?");
    expect((field(document.body, "Since the last count") as HTMLInputElement).checked).toBe(true);
    act(() => field(document.body, "Before it (Thu 1 Jan, 9:00 pm)").click());
    expect(onChange).toHaveBeenCalledWith("before");
  });

  it("asks whether the cash changes hands when something is put right, with nothing chosen", () => {
    const onChange = vi.fn();
    render(<CashQuestion kind="undo" lastCountAt={null} value={null} onChange={onChange} />);
    expect(document.body.textContent).toContain("Was the cash handed over now?");
    expect((field(document.body, "Yes") as HTMLInputElement).checked).toBe(false);
    act(() => field(document.body, "No, it was entered wrong").click());
    expect(onChange).toHaveBeenCalledWith("wrong");
  });
});

describe("useHere", () => {
  function Probe({ on = true }: { on?: boolean }) {
    const { here, error, reload } = useHere(on);
    const [seen, setSeen] = useState(false);
    return (
      <>
        <p>{here?.today ?? error ?? "-"}</p>
        <button type="button" onClick={() => (setSeen(!seen), reload())}>
          again
        </button>
      </>
    );
  }

  it("asks /cashbook/here, says why it failed and can ask again", async () => {
    const fetchMock = vi.fn(async () => apiError(403, "FORBIDDEN", "Not allowed."));
    vi.stubGlobal("fetch", fetchMock);
    render(<Probe />);
    await act(async () => {});
    expect(document.body.textContent).toContain("Not allowed.");
    fetchMock.mockImplementation(async () => json(200, { today: "2026-12-25" }));
    await act(async () => button(document.body, "again").click());
    expect(document.body.textContent).toContain("2026-12-25");
    expect(fetchMock.mock.calls.map((c) => (c as unknown as [string])[0])).toEqual(["/api/cashbook/here", "/api/cashbook/here"]);
  });

  it("asks nothing while it is off", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<Probe on={false} />);
    await act(async () => {});
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
