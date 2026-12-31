// @vitest-environment jsdom
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { LOOK_SCRIPT } from "./look-script.ts";
import { readLook, setLook } from "./look.ts";

// The device, which can turn dark in the evening.
let night = false;
let turned: () => void = () => {};
const shown = () => document.documentElement.dataset.theme;
const device = (dark: boolean) => {
  night = dark;
  turned();
};

beforeAll(() => {
  vi.stubGlobal("matchMedia", () => ({ get matches() { return night; }, addEventListener: (_: string, f: () => void) => (turned = f) }));
  new Function(LOOK_SCRIPT)();
});
beforeEach(() => {
  localStorage.clear();
  device(false);
});

it("follows the device until something is chosen, also while the page is open", () => {
  expect([readLook(), shown()]).toEqual(["device", "light"]);
  device(true);
  expect(shown()).toBe("dark");
});

it("keeps to what was chosen, whatever the device does, and goes back to the device", () => {
  setLook("dark");
  expect([readLook(), shown()]).toEqual(["dark", "dark"]);
  setLook("light");
  device(true);
  expect([readLook(), shown()]).toEqual(["light", "light"]);
  setLook("device");
  expect(shown()).toBe("dark");
});

it("takes the device's for a stored value it does not know, or a storage it may not read", () => {
  localStorage.setItem("vyom.look", "purple");
  device(true);
  expect([readLook(), shown()]).toEqual(["device", "dark"]);
  const blocked = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  device(false);
  expect([readLook(), shown()]).toEqual(["device", "light"]);
  blocked.mockRestore();
});
