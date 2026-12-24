import { describe, expect, it } from "vitest";
import {
  addOption,
  addValue,
  addBack,
  blankRow,
  cards,
  chosenRow,
  combinationCount,
  emptyModel,
  fillAll,
  holderOf,
  unfinished,
  keepStockHere,
  loadModel,
  patchRow,
  removeOption,
  removeRow,
  removeValue,
  renameOption,
  renameValue,
  removedRows,
  sentRows,
  sentValues,
  setOptionsOn,
  willDelete,
  DUPLICATE_VALUE,
  TOO_MANY_VARIANTS,
  type Model,
  type Row,
  type Step,
} from "./product-model.ts";

const stored = (id: string, optionValues: string[], o: Partial<{ price: string; costPrice: string; barcode: string; inStock: boolean }> = {}) => ({
  id,
  optionValues,
  price: o.price ?? "100.00",
  costPrice: o.costPrice ?? "",
  piecePrice: "",
  barcode: o.barcode ?? "",
  inStock: o.inStock ?? false,
});
const ok = (step: Step): Model => {
  if (!("model" in step)) throw new Error(`refused: ${step.error}`);
  return step.model;
};
const labels = (m: Model) => sentRows(m).map((r) => sentValues(m, r).join(" / "));
const optionKey = (m: Model, name: string) => m.options.find((o) => o.name === name)!.key;
const valueKey = (m: Model, name: string, text: string) => m.options.find((o) => o.name === name)!.values.find((v) => v.text === text)!.key;
const rowFor = (m: Model, text: string) => m.rows.find((r) => sentValues(m, r).join(" / ") === text)!;

// Size M, L with Colour White, and a stored row for each.
const sizeColour = () =>
  loadModel(["Size", "Colour"], [stored("a", ["M", "White"], { price: "180.00", barcode: "1001", inStock: true, costPrice: "450.00" }), stored("b", ["L", "White"], { price: "190.00" })]);

describe("options and rows keep their identity", () => {
  it("renaming a value changes only its text: the row keeps its id, prices and stock", () => {
    const m = sizeColour();
    const size = optionKey(m, "Size");
    const medium = valueKey(m, "Size", "M");
    const next = renameValue(m, size, medium, "Medium");
    if (!("model" in next)) throw new Error(next.error);
    const row = rowFor(next.model, "Medium / White");
    expect(row.id).toBe("a");
    expect(row.price).toBe("180.00");
    expect(row.inStock).toBe(true);
    expect(row.barcode).toBe("1001");
  });

  it("swapping two option names changes no row", () => {
    const m = sizeColour();
    const before = m.rows.map((r) => [r.key, r.id, r.picks]);
    const swapped = renameOption(renameOption(m, optionKey(m, "Size"), "Colour"), optionKey(m, "Colour"), "Size");
    const after = swapped.rows.map((r) => [r.key, r.id, r.picks]);
    expect(after).toEqual(before);
  });

  it("renaming a value to a text another value has (any case) is refused, and nothing changes", () => {
    const m = sizeColour();
    const step = renameValue(m, optionKey(m, "Size"), valueKey(m, "Size", "M"), " l ");
    expect(step).toEqual({ error: DUPLICATE_VALUE });
  });

  it("a value typed again in another case brings back its key", () => {
    const m = sizeColour();
    const size = optionKey(m, "Size");
    const medium = valueKey(m, "Size", "M");
    const without = removeValue(m, size, medium);
    const back = ok(addValue(without, size, "  m "));
    expect(valueKey(back, "Size", "M")).toBe(medium);
    expect(rowFor(back, "M / White").id).toBe("a");
  });
});

describe("a value typed again", () => {
  it("keeps its stored spelling", () => {
    const m = loadModel(["Size"], [stored("a", ["XL"]), stored("b", ["S"])]);
    const size = optionKey(m, "Size");
    const step = addValue(removeValue(m, size, valueKey(m, "Size", "XL")), size, " xl ");
    expect("model" in step && step.model.options[0]!.values.map((v) => v.text)).toEqual(["S", "XL"]);
  });
});

describe("adding and removing options and values", () => {
  it("the first value of a new option goes to every row, keeping id, prices, barcode and stock", () => {
    const m = loadModel([], [stored("plain", [], { price: "180.00", inStock: true, barcode: "77" })]);
    const withOption = addOption(setOptionsOn(m, true));
    const size = withOption.options[0]!.key;
    const next = ok(addValue(renameOption(withOption, size, "Size"), size, "6"));
    expect(labels(next)).toEqual(["6"]);
    const row = sentRows(next)[0]!;
    expect(row.id).toBe("plain");
    expect(row.price).toBe("180.00");
    expect(row.barcode).toBe("77");
    expect(row.inStock).toBe(true);
  });

  it("a further value adds only its combinations, priced from the row beside it, with no barcode or stock", () => {
    const m = sizeColour();
    const colour = optionKey(m, "Colour");
    const next = ok(addValue(m, colour, "Black"));
    expect(labels(next).sort()).toEqual(["L / Black", "L / White", "M / Black", "M / White"]);
    const black = rowFor(next, "M / Black");
    expect(black.id).toBeNull();
    expect(black.price).toBe("180.00");
    expect(black.costPrice).toBe("450.00");
    expect(black.barcode).toBe("");
    expect(black.inStock).toBe(false);
  });

  it("removing a value makes its rows stop being sent; typing it again brings them back as they were", () => {
    const base = sizeColour();
    const m = ok(addValue(base, optionKey(base, "Colour"), "Black"));
    const colour = optionKey(m, "Colour");
    const without = removeValue(m, colour, valueKey(m, "Colour", "Black"));
    expect(labels(without)).toEqual(["M / White", "L / White"]);
    const back = ok(addValue(without, colour, "Black"));
    expect(labels(back).sort()).toEqual(["L / Black", "L / White", "M / Black", "M / White"]);
    expect(rowFor(back, "M / Black").price).toBe("180.00");
  });

  it("removing an option keeps the row with stock among rows that now match, and new ones that lose vanish", () => {
    const base = sizeColour();
    const m = ok(addValue(base, optionKey(base, "Colour"), "Black"));
    const next = removeOption(m, optionKey(m, "Colour"));
    expect(labels(next)).toEqual(["M", "L"]);
    expect(sentRows(next).map((r) => r.id)).toEqual(["a", "b"]);
    expect(next.rows).toHaveLength(2);
  });

  it("turning options off sends one row (the one with stock) with no option values, and on again restores everything", () => {
    const m = sizeColour();
    const off = setOptionsOn(m, false);
    expect(sentRows(off)).toHaveLength(1);
    expect(sentRows(off)[0]!.id).toBe("a");
    expect(sentValues(off, sentRows(off)[0]!)).toEqual([]);
    const on = setOptionsOn(off, true);
    expect(sentRows(on).map((r) => r.id)).toEqual(["a", "b"]);
    expect(labels(on)).toEqual(["M / White", "L / White"]);
  });
});

describe("a product with no combination yet", () => {
  it("turning options on keeps what was typed in the plain row, which is still the one sent", () => {
    const m = emptyModel();
    const next = setOptionsOn(patchRow(m, m.rows[0]!.key, { price: "99.00" }), true);
    expect(sentRows(next).map((r) => r.price)).toEqual(["99.00"]);
    const named = renameOption(addOption(next), "", "");
    expect(sentRows(addOption(named)).map((r) => r.price)).toEqual(["99.00"]);
  });

  it("an option without a name or without a value says what to finish", () => {
    const m = addOption(setOptionsOn(emptyModel(), true));
    expect(unfinished(m)).toBeTruthy();
    expect(unfinished(renameOption(m, m.options[0]!.key, "Size"))).toBeTruthy();
  });
});

describe("loading and the limit of 100", () => {
  it("adds the missing combinations as removed rows when all combinations are at most 100", () => {
    const m = loadModel(["Size", "Colour"], [stored("a", ["M", "White"]), stored("b", ["L", "Black"])]);
    expect(combinationCount(m)).toBe(4);
    expect(m.rows).toHaveLength(4);
    const added = m.rows.filter((r) => r.id === null);
    expect(added).toHaveLength(2);
    expect(added.every((r) => r.removed)).toBe(true);
    expect(removedRows(m)).toHaveLength(2);
  });

  it("leaves the missing combinations out above 100", () => {
    const variants = Array.from({ length: 11 }, (_, i) => stored(`v${i}`, [`S${i}`, `C${i % 10}`]));
    const m = loadModel(["Size", "Colour"], variants);
    expect(m.rows).toHaveLength(11);
    expect(combinationCount(m)).toBe(110);
  });

  it("refuses a value that would send more than 100 rows, and leaves the table as it was", () => {
    const pairs = Array.from({ length: 100 }, (_, i) => stored(`s${i}`, [`S${Math.floor(i / 10)}`, `C${i % 10}`]));
    const m = loadModel(["Size", "Colour"], pairs);
    expect(combinationCount(m)).toBe(100);
    const refused = addValue(m, optionKey(m, "Colour"), "Extra");
    expect(refused).toEqual({ error: TOO_MANY_VARIANTS });
    expect(combinationCount(m)).toBe(100);
  });
});

describe("the stock, rows and bulk changes", () => {
  it("keeping the stock here moves id, barcode, prices, cost and stock to the chosen row", () => {
    const plain = loadModel([], [stored("a", [], { price: "180.00", barcode: "1001", inStock: true, costPrice: "450.00" })]);
    let m = addOption(setOptionsOn(plain, true));
    const size = m.options[0]!.key;
    m = ok(addValue(ok(addValue(renameOption(m, size, "Size"), size, "M")), size, "L"));
    m = patchRow(m, rowFor(m, "L").key, { price: "190.00", costPrice: "" });
    const next = keepStockHere(m, rowFor(m, "L").key);
    const target = rowFor(next, "L");
    const old = rowFor(next, "M");
    expect(target).toMatchObject({ id: "a", barcode: "1001", price: "180.00", costPrice: "450.00", inStock: true });
    expect(old).toMatchObject({ id: null, price: "190.00", costPrice: "", inStock: false });
  });

  it("a product that already had options has no stock to move", () => {
    const m = sizeColour();
    expect(holderOf(m)).toBeUndefined();
    expect(keepStockHere(m, rowFor(m, "L / White").key)).toBe(m);
  });

  it("'Apply to all' sets the price on rows that are shown, not on removed rows", () => {
    const base = sizeColour();
    const m = removeRow(base, rowFor(base, "L / White").key);
    const next = fillAll(m, "price", "250.00");
    expect(rowFor(next, "M / White").price).toBe("250.00");
    expect(next.rows.find((r) => r.removed)!.price).toBe("190.00");
  });

  it("a removed row is listed as removed until it is added back", () => {
    const m = sizeColour();
    const row = rowFor(m, "L / White");
    const gone = removeRow(m, row.key);
    expect(labels(gone)).toEqual(["M / White"]);
    expect(willDelete(gone).map((r) => r.id)).toEqual(["b"]);
    expect(labels(addBack(gone, row.key))).toEqual(["M / White", "L / White"]);
  });

  it("a stored row that no longer matches is listed as to be deleted", () => {
    const base = sizeColour();
    const m = removeValue(base, optionKey(base, "Size"), valueKey(base, "Size", "L"));
    expect(willDelete(m).map((r) => r.id)).toEqual(["b"]);
  });

  it("the stock holder is found among the shown rows, and chosen row falls back to the first stored", () => {
    const m = emptyModel();
    expect(chosenRow(m).id).toBeNull();
    const base = sizeColour();
    const patched = patchRow(base, rowFor(base, "M / White").key, { price: "1.00" });
    expect(rowFor(patched, "M / White").price).toBe("1.00");
  });
});

// Random walks over the model: after every step the promises of the form must still hold, contents included.
describe("random sequences keep every promise", () => {
  const rng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const WORDS = ["S", "M", "L", "XL"];
  // A stored row with every box filled, so a box that gets blanked shows.
  const full = (id: string, values: string[], o: { inStock?: boolean; barcode?: string } = {}) => ({
    ...stored(id, values, { ...o, price: `1${id.length}0.00`, costPrice: `5${id.length}.00` }),
    piecePrice: "2.00",
  });
  const small: (() => Model)[] = [
    () => emptyModel(),
    () => loadModel([], [full("p", [], { inStock: true, barcode: "900" })]),
    () => loadModel(["Size", "Colour"], [full("a", ["S", "M"], { barcode: "901" }), full("bb", ["S", "L"], { inStock: true }), full("ccc", ["M", "M"])]),
    () => loadModel(["Size"], [full("a", ["S"]), full("bb", ["M"], { inStock: true, barcode: "902" })]),
  ];
  // 90 combinations, near the limit; and 40 stored rows of 1600 combinations, as an import leaves them.
  const large = () => loadModel(["Size", "Colour"], Array.from({ length: 90 }, (_, i) => full(`v${i}`, [`S${i % 30}`, `C${Math.floor(i / 30)}`], { inStock: i === 61 })));
  const sparse = () => loadModel(["Size", "Colour"], Array.from({ length: 40 }, (_, i) => full(`v${i}`, [`S${i}`, `C${i}`], { inStock: i === 7 })));
  const start = (seed: number) => (seed % 100 === 0 ? large() : seed % 100 === 1 ? sparse() : small[seed % small.length]!());
  const contents = (r: Row) => JSON.stringify([r.id, r.price, r.costPrice, r.piecePrice, r.barcode, r.openingQty, r.openingExpiry, r.inStock]);
  const snapshot = (m: Model) => sentRows(m).map((r) => JSON.stringify([r.key, contents(r), sentValues(m, r).map((t) => t.toLowerCase())])).sort();
  // Every combination the living values make with `vk`, as far as the form promises to make rows for them.
  const missing = (m: Model, k: string, vk: string): boolean => {
    const others = m.options.filter((o) => o.key !== k && o.values.length > 0);
    const combos = others.reduce<Record<string, string>[]>((acc, o) => acc.flatMap((p) => o.values.map((v) => ({ ...p, [o.key]: v.key }))), [{}]);
    const have = new Set(cards(m).filter((r) => r.picks[k] === vk).map((r) => JSON.stringify(others.map((o) => r.picks[o.key]))));
    return combos.some((c) => !have.has(JSON.stringify(others.map((o) => c[o.key]))));
  };

  function walk(seed: number) {
    const rand = rng(seed);
    const pick = <T,>(list: T[]): T | undefined => list[Math.floor(rand() * list.length)];
    let m = start(seed);
    const gone = new Set<string>();
    const trail: string[] = [];
    const fail = (why: string) => {
      throw new Error(`seed ${seed}: ${why} after ${trail.join(", ")}`);
    };
    for (let step = 0; step < 25; step++) {
      const before = m;
      const option = pick(m.options);
      const value = option && pick(option.values);
      const kind = pick(["add", "add", "add", "rename", "remove", "remove", "retype", "option", "unoption", "toggle", "removeRow", "addBack", "keep", "type"])!;
      trail.push(kind);
      let edited: string[] = [];
      const take = (s: Step) => {
        if ("model" in s) m = s.model;
      };
      if (kind === "add" && option && m.optionsOn) {
        // Mostly a new word, sometimes one that may be there already.
        const s = addValue(m, option.key, rand() < 0.7 ? `W${step}` : pick(WORDS)!);
        take(s);
        const added = "model" in s ? m.options.find((o) => o.key === option.key)!.values.at(-1) : undefined;
        const isNew = added && option.values.length > 0 && !option.values.some((v) => v.key === added.key) && !option.retired.some((v) => v.key === added.key);
        if (isNew && missing(m, option.key, added.key)) fail("a new value left a combination out");
      }
      if (kind === "rename" && option && value && m.optionsOn) take(renameValue(m, option.key, value.key, rand() < 0.5 ? `N${step}` : pick(WORDS)!));
      if (kind === "remove" && option && value && m.optionsOn) {
        m = removeValue(m, option.key, value.key);
        if (m.options.find((o) => o.key === option.key)!.values.length === 0) fail("an option lost its last value");
      }
      // A value removed some steps ago is typed again.
      const old = option && pick(option.retired);
      if (kind === "retype" && option && old && m.optionsOn && !option.values.some((v) => v.text.toLowerCase() === old.text.toLowerCase())) {
        const s = addValue(m, option.key, ` ${old.text.toLowerCase()} `);
        take(s);
        if ("model" in s) {
          const last = m.options.find((o) => o.key === option.key)!.values.at(-1)!;
          const twins = option.retired.filter((v) => v.text.toLowerCase() === old.text.toLowerCase());
          if (!twins.some((v) => v.key === last.key && v.text === last.text)) fail("a retyped value did not come back as it was");
        }
      }
      if (kind === "option" && m.optionsOn && m.options.length < 3) {
        m = addOption(m);
        m = renameOption(m, m.options.at(-1)!.key, `Option ${step}`);
      }
      if (kind === "unoption" && option && m.optionsOn) {
        const groups = new Map<string, string[]>();
        for (const r of m.rows) {
          if (gone.has(r.key)) continue;
          const sig = JSON.stringify(Object.entries(r.picks).filter(([k]) => k !== option.key).sort());
          groups.set(sig, [...(groups.get(sig) ?? []), r.key]);
        }
        m = removeOption(m, option.key);
        const sent = new Set(sentRows(m).map((r) => r.key));
        for (const keys of groups.values()) if (keys.length > 1 && keys.some((k) => sent.has(k)) && m.options.length > 0) for (const k of keys) if (!sent.has(k)) gone.add(k);
      }
      if (kind === "toggle") m = setOptionsOn(m, !m.optionsOn);
      if (kind === "removeRow" && m.optionsOn) {
        const r = pick(cards(m));
        if (r) m = removeRow(m, r.key);
      }
      if (kind === "addBack" && m.optionsOn) {
        const r = pick(removedRows(m));
        if (r) m = addBack(m, r.key);
      }
      if (kind === "keep") {
        const to = pick(cards(m));
        const from = holderOf(m);
        if (to && from) {
          m = keepStockHere(m, to.key);
          edited = [from.key, to.key];
        }
      }
      if (kind === "type") {
        const r = pick(sentRows(m));
        if (r) {
          m = patchRow(m, r.key, { [pick(["price", "costPrice", "piecePrice", "openingQty"])!]: String(step + 1) });
          edited = [r.key];
        }
      }

      const after = new Map(m.rows.map((r) => [r.key, r]));
      for (const r of before.rows) {
        const now = after.get(r.key);
        if (!now && (r.id !== null || kind !== "unoption")) fail("a row was lost");
        if (now && !edited.includes(r.key) && contents(now) !== contents(r)) fail("a row's contents changed by themselves");
      }
      const ids = m.rows.flatMap((r) => (r.id === null ? [] : [r.id]));
      if (new Set(ids).size !== ids.length) fail("a stored id appears twice");
      const sent = sentRows(m);
      if (sent.length > 100) fail("more than 100 rows are sent");
      const combos = sent.map((r) => sentValues(m, r).join("|").toLowerCase());
      if (new Set(combos).size !== combos.length) fail("two sent rows are the same combination");
      if (sent.some((r) => gone.has(r.key))) fail("a dropped row came back");
      const listed = new Set(willDelete(m).map((r) => r.key));
      const sentKeys = new Set(sent.map((r) => r.key));
      for (const r of m.rows) if (r.id !== null && !listed.has(r.key) && !sentKeys.has(r.key)) fail("a stored row is neither sent nor listed");
      if (m.rows.some((r) => r.inStock && r.dropped !== null)) fail("the stocked row was dropped");
      if (snapshot(setOptionsOn(setOptionsOn(m, !m.optionsOn), m.optionsOn)).join() !== snapshot(m).join()) fail("options off and on changed something");
    }
  }

  it("over 3000 fixed seeds", () => {
    for (let seed = 1; seed <= 3000; seed++) walk(seed);
  }, 20_000);

  it("a sparse product from an import counts only the rows it sends against the limit", () => {
    const m = loadModel(["Size", "Colour"], Array.from({ length: 40 }, (_, i) => stored(`v${i}`, [`S${i}`, `C${i}`])));
    const step = addValue(m, optionKey(m, "Size"), "New");
    expect("model" in step && sentRows(step.model).length).toBe(80);
  });
});
