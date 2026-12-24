// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it } from "vitest";
import { mount } from "@/test/dom.tsx";
import { changedFields, useSavedForm, type SavedForm } from "./form.ts";

type Saved = { name: string; tags: string[] };
const start: Saved = { name: "Bakers", tags: ["a", "b"] };

// Mounts the hook and returns its latest result, plus a way to give it a new saved value.
function setup<T extends object>(initial: T) {
  let form!: SavedForm<T>;
  function Probe({ saved }: { saved: T }) {
    form = useSavedForm(saved);
    return null;
  }
  const m = mount(<Probe saved={initial} />);
  return {
    get form() {
      return form;
    },
    rerender: (saved: T) => m.rerender(<Probe saved={saved} />),
    unmount: m.unmount,
  };
}

describe("useSavedForm rules", () => {
  it("an untouched field always shows the latest saved value", () => {
    const t = setup(start);
    t.rerender({ ...start, name: "Server" });
    expect(t.form.values.name).toBe("Server");
    t.unmount();
  });

  it("a touched field keeps the user's value when the saved value changes", () => {
    const t = setup(start);
    act(() => t.form.set({ name: "Mine" }));
    t.rerender({ ...start, name: "Server" });
    expect(t.form.values.name).toBe("Mine");
    expect(changedFields({ ...start, name: "Server" }, t.form.values)).toEqual({ name: "Mine" });
    t.unmount();
  });

  it("a field set back to the saved value becomes untouched", () => {
    const t = setup(start);
    act(() => t.form.set({ name: "Mine" }));
    act(() => t.form.set({ name: "Bakers" }));
    t.rerender({ ...start, name: "Server" });
    expect(t.form.values.name).toBe("Server");
    expect(changedFields({ ...start, name: "Server" }, t.form.values)).toEqual({});
    t.unmount();
  });

  it("a field set back to the saved value stays touched while a save is running", () => {
    const t = setup(start);
    act(() => t.form.set({ name: "Mine" }));
    act(() => t.form.begin());
    act(() => t.form.set({ name: "Bakers" }));
    t.rerender({ ...start, name: "Server" });
    expect(t.form.values.name).toBe("Bakers");
    t.unmount();
  });

  it("after a failed save, a field set back to the saved value is untouched, even if set during the save", () => {
    const t = setup(start);
    act(() => t.form.set({ name: "Mine" }));
    act(() => t.form.begin());
    act(() => t.form.set({ name: "Bakers" }));
    act(() => t.form.fail());
    t.rerender({ ...start, name: "Server" });
    expect(t.form.values.name).toBe("Server");
    t.unmount();
  });

  it("after a failed save, a field set back to the saved value is untouched once the save has ended", () => {
    const t = setup(start);
    act(() => t.form.set({ name: "Mine" }));
    act(() => t.form.begin());
    act(() => t.form.fail());
    act(() => t.form.set({ name: "Bakers" }));
    t.rerender({ ...start, name: "Server" });
    expect(t.form.values.name).toBe("Server");
    t.unmount();
  });

  it("after a successful save, a field set back to the saved value is untouched once the save has ended", () => {
    const t = setup(start);
    act(() => t.form.set({ name: "Mine" }));
    act(() => t.form.begin());
    act(() => t.form.succeed());
    act(() => t.form.set({ name: "Bakers" }));
    t.rerender({ ...start, name: "Server" });
    expect(t.form.values.name).toBe("Server");
    t.unmount();
  });

  it("after a failed save, a field equal to the latest saved value is dropped, not the one from when the save began", () => {
    const t = setup(start);
    act(() => t.form.set({ name: "Mine" }));
    act(() => t.form.begin());
    // The save's handler holds the fail() from when it started, as a submit handler does.
    const failFromSaveStart = t.form.fail;
    t.rerender({ ...start, name: "Server" });
    act(() => t.form.set({ name: "Server" }));
    act(() => failFromSaveStart());
    t.rerender({ ...start, name: "Later" });
    expect(t.form.values.name).toBe("Later");
    t.unmount();
  });

  it("after success, a field equal to what was sent becomes untouched", () => {
    const t = setup(start);
    act(() => t.form.set({ name: "Sent" }));
    act(() => t.form.begin());
    act(() => t.form.succeed());
    t.rerender({ ...start, name: "Sent" });
    t.rerender({ ...start, name: "Server" });
    expect(t.form.values.name).toBe("Server");
    t.unmount();
  });

  it("after success, a field changed since the save stays touched, even when set back to the old saved value", () => {
    const t = setup(start);
    act(() => t.form.set({ name: "Sent" }));
    act(() => t.form.begin());
    act(() => t.form.set({ name: "Later" }));
    act(() => t.form.succeed());
    t.rerender({ ...start, name: "Sent" });
    expect(t.form.values.name).toBe("Later");
    act(() => t.form.begin());
    act(() => t.form.set({ name: "Bakers" }));
    act(() => t.form.succeed());
    t.rerender({ ...start, name: "Sent" });
    expect(t.form.values.name).toBe("Bakers");
    expect(changedFields({ ...start, name: "Sent" }, t.form.values)).toEqual({ name: "Bakers" });
    t.unmount();
  });

  it("when a save fails, nothing the user typed is lost", () => {
    const t = setup(start);
    act(() => t.form.set({ name: "Mine" }));
    act(() => t.form.begin());
    act(() => t.form.fail());
    expect(t.form.values.name).toBe("Mine");
    t.unmount();
  });

  it("reset puts every field back on the saved values", () => {
    const t = setup(start);
    act(() => t.form.set({ name: "Mine" }));
    act(() => t.form.reset());
    expect(t.form.values).toEqual(start);
    t.unmount();
  });

  it("compares lists by content, ignoring order", () => {
    const t = setup(start);
    act(() => t.form.set({ tags: ["b", "a"] }));
    expect(changedFields(start, t.form.values)).toEqual({});
    act(() => t.form.set({ tags: ["a", "c"] }));
    expect(changedFields(start, t.form.values)).toEqual({ tags: ["a", "c"] });
    t.rerender({ ...start, tags: ["x"] });
    expect(t.form.values.tags).toEqual(["a", "c"]);
    t.unmount();
  });

  it("a value is never undefined, even after a field is erased and restored", () => {
    const t = setup(start);
    act(() => t.form.set({ name: "" }));
    act(() => t.form.set({ name: "Bakers" }));
    expect(Object.values(t.form.values).every((value) => value !== undefined)).toBe(true);
    expect(t.form.values.name).toBe("Bakers");
    t.unmount();
  });
});
