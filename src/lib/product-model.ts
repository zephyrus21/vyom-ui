// The options, values and rows of the product form. Each has a local key that never changes: a rename changes text only,
// so a row keeps its id, prices and stock. What is sent is derived from this state (sentRows), never stored separately.
export const MAX_ROWS = 100;
export const TOO_MANY_VARIANTS = "A product can have up to 100 variants. Remove some values to add more.";
export const DUPLICATE_VALUE = "The same option value is written two ways, such as Red and red. Use one spelling.";
export const FINISH_OPTIONS = "Finish the options: every option needs a name and at least one value.";
export const EMPTY_VALUE = "Enter a value.";

export type Value = { key: string; text: string };
export type Option = { key: string; name: string; values: Value[]; retired: Value[] };
export type Row = {
  key: string;
  id: string | null;
  picks: Record<string, string>;
  price: string;
  costPrice: string;
  piecePrice: string;
  barcode: string;
  openingQty: string;
  openingExpiry: string;
  inStock: boolean;
  removed: boolean;
  // Set when "Remove option" left this row out, to the name it had then. It never comes back.
  dropped: string | null;
};
// `plainStocked`: the stored product had no options and has stock, so its stock can be given to any combination.
export type Model = { optionsOn: boolean; options: Option[]; rows: Row[]; plainStocked: boolean };
export type Step = { model: Model } | { error: string };
export type StoredVariant = { id: string; optionValues: string[]; price: string; costPrice: string; piecePrice: string; barcode: string; inStock: boolean };

let seq = 0;
const newKey = (prefix: string) => `${prefix}${++seq}`;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function blankRow(picks: Record<string, string> = {}): Row {
  return { key: newKey("r"), id: null, picks, price: "", costPrice: "", piecePrice: "", barcode: "", openingQty: "", openingExpiry: "", inStock: false, removed: false, dropped: null };
}

export function emptyModel(): Model {
  return { optionsOn: false, options: [], rows: [blankRow()], plainStocked: false };
}

export const livingOptions = (m: Model): Option[] => m.options.filter((o) => o.values.length > 0);
// Options change what is shown and sent only once one of them has a value.
export const isTable = (m: Model): boolean => m.optionsOn && livingOptions(m).length > 0;

export function combinationCount(m: Model): number {
  return livingOptions(m).reduce((n, o) => n * o.values.length, 1);
}

// Every combination of the living values, as picks.
function combosOf(options: Option[]): Record<string, string>[] {
  return options.reduce<Record<string, string>[]>((acc, o) => acc.flatMap((p) => o.values.map((v) => ({ ...p, [o.key]: v.key }))), [{}]);
}

const picksMatch = (picks: Record<string, string>, want: Record<string, string>) => Object.entries(want).every(([k, v]) => picks[k] === v);

// A row matches when it points at a living value of every option that has values, and has no pick for an option with none.
// A value removed therefore takes its rows out of the form until it is typed again.
function matches(row: Row, m: Model): boolean {
  return row.dropped === null && m.options.every((o) => (o.values.length === 0 ? row.picks[o.key] === undefined : o.values.some((v) => v.key === row.picks[o.key])));
}

// The rows shown as combinations when options are on.
export function cards(m: Model): Row[] {
  return m.rows.filter((r) => !r.removed && matches(r, m));
}

// Removed by the person, and able to be added back.
export function removedRows(m: Model): Row[] {
  return m.rows.filter((r) => r.removed && matches(r, m));
}

// The plain fields: the row with stock, else the first stored, else the first; rows that are shown go first.
export function chosenRow(m: Model): Row {
  const pool = [...cards(m), ...m.rows.filter((r) => r.dropped === null)];
  return pool.find((r) => r.inStock) ?? pool.find((r) => r.id !== null) ?? pool[0]!;
}

// The rows the product is saved with.
export function sentRows(m: Model): Row[] {
  return isTable(m) ? cards(m) : [chosenRow(m)];
}

// The option values of a row as they are sent (empty while no option has a value or options are off).
export function sentValues(m: Model, row: Row): string[] {
  return isTable(m) ? livingOptions(m).map((o) => o.values.find((v) => v.key === row.picks[o.key])?.text ?? "") : [];
}

// The combination's text for a row, removed values too; "" for an option the row does not pick.
export function comboText(m: Model, row: Row): string[] {
  return m.options.map((o) => [...o.values, ...o.retired].find((v) => v.key === row.picks[o.key])?.text ?? "");
}

// The row's name on screen.
export const rowName = (m: Model, row: Row): string => row.dropped || comboText(m, row).filter(Boolean).join(" / ") || "The product as it is now";

// Stored rows the save will leave out: they are deleted.
export function willDelete(m: Model): Row[] {
  const sent = new Set(sentRows(m).map((r) => r.key));
  return m.rows.filter((r) => r.id !== null && !sent.has(r.key));
}

// The first option that still needs a name or a value.
export function unfinished(m: Model): Option | undefined {
  return m.optionsOn ? m.options.find((o) => o.name.trim() === "" || o.values.length === 0) : undefined;
}

// The stored product as the form starts from. Combinations the product does not have are added as removed rows, when all of them are at most 100.
export function loadModel(names: string[], stored: StoredVariant[]): Model {
  const options: Option[] = names.map((name) => ({ key: newKey("o"), name, values: [], retired: [] }));
  options.forEach((o, k) => {
    for (const v of stored) {
      const text = v.optionValues[k];
      if (text !== undefined && !o.values.some((x) => same(x.text, text))) o.values.push({ key: newKey("v"), text });
    }
  });
  const rows: Row[] = stored.map((v) => {
    const picks: Record<string, string> = {};
    options.forEach((o, k) => {
      const hit = o.values.find((x) => same(x.text, v.optionValues[k] ?? ""));
      if (hit) picks[o.key] = hit.key;
    });
    return { ...blankRow(picks), id: v.id, price: v.price, costPrice: v.costPrice, piecePrice: v.piecePrice, barcode: v.barcode, inStock: v.inStock };
  });
  const m: Model = { optionsOn: names.length > 0, options, rows, plainStocked: names.length === 0 && rows.some((r) => r.inStock) };
  if (names.length > 0 && combinationCount(m) <= MAX_ROWS) {
    for (const combo of combosOf(options)) {
      if (!rows.some((r) => picksMatch(r.picks, combo))) rows.push({ ...blankRow(combo), removed: true });
    }
  }
  return m;
}

export function setOptionsOn(m: Model, on: boolean): Model {
  return { ...m, optionsOn: on };
}

export function addOption(m: Model): Model {
  return { ...m, options: [...m.options, { key: newKey("o"), name: "", values: [], retired: [] }] };
}

export function renameOption(m: Model, k: string, name: string): Model {
  return { ...m, options: m.options.map((o) => (o.key === k ? { ...o, name } : o)) };
}

// Of the rows that now have the same picks one stays: with stock, else the first stored, else the first, and one that was
// shown before a hidden one. The others are dropped for good: new ones vanish, stored ones are listed as to be deleted.
export function removeOption(m: Model, k: string): Model {
  const options = m.options.filter((o) => o.key !== k);
  const shown = new Set(cards(m).map((r) => r.key));
  const without = (r: Row) => {
    const picks = { ...r.picks };
    delete picks[k];
    return picks;
  };
  const groups = new Map<string, Row[]>();
  for (const r of m.rows) {
    if (r.dropped !== null) continue;
    const signature = JSON.stringify(Object.entries(without(r)).sort());
    groups.set(signature, [...(groups.get(signature) ?? []), r]);
  }
  const keepers = new Map<string, boolean>();
  const losers = new Set<string>();
  for (const members of groups.values()) {
    const pool = [...members.filter((r) => shown.has(r.key)), ...members];
    const keeper = pool.find((r) => r.inStock) ?? pool.find((r) => r.id !== null) ?? pool[0]!;
    keepers.set(keeper.key, members.every((r) => r.removed));
    for (const r of members) if (r !== keeper) losers.add(r.key);
  }
  const rows = m.rows.flatMap((r) => {
    if (losers.has(r.key)) return r.id === null ? [] : [{ ...r, dropped: rowName(m, r) }];
    return [{ ...r, picks: without(r), removed: keepers.get(r.key) ?? r.removed }];
  });
  return { ...m, options, rows };
}

// A new value. Typed again (ignoring case and outer spaces) it takes back its key, and its rows with it. A value new to an
// option that has others gets a row for each combination, priced from the row beside it. The first value of an option goes to every row.
export function addValue(m: Model, k: string, text: string): Step {
  const t = text.trim();
  const opt = m.options.find((o) => o.key === k);
  if (!opt || t === "") return { model: m };
  if (opt.values.some((v) => same(v.text, t))) return { error: DUPLICATE_VALUE };
  const back = opt.retired.findLast((v) => same(v.text, t));
  const value: Value = back ?? { key: newKey("v"), text: t };
  const options = m.options.map((o) => (o.key !== k ? o : { ...o, values: [...o.values, value], retired: o.retired.filter((v) => v.key !== value.key) }));
  const next: Model = { ...m, options };

  if (opt.values.length === 0) {
    next.rows = m.rows.map((r) => (r.dropped === null && r.picks[k] === undefined ? { ...r, picks: { ...r.picks, [k]: value.key } } : r));
  } else if (!back || combinationCount(next) <= MAX_ROWS) {
    // ponytail: above 100 combinations a value typed again only brings its own rows back; values added meanwhile get none with it.
    const others = livingOptions(next).filter((o) => o.key !== k);
    if (!back && others.reduce((n, o) => n * o.values.length, 1) > MAX_ROWS) return { error: TOO_MANY_VARIANTS };
    const rows = [...m.rows];
    const live = rows.filter((r) => r.dropped === null);
    for (const combo of combosOf(others)) {
      const target = { ...combo, [k]: value.key };
      if (live.some((r) => picksMatch(r.picks, target))) continue;
      const beside = live.find((r) => picksMatch(r.picks, combo) && !r.removed) ?? live.find((r) => picksMatch(r.picks, combo));
      rows.push({ ...blankRow(target), price: beside?.price ?? "", costPrice: beside?.costPrice ?? "", piecePrice: beside?.piecePrice ?? "" });
    }
    next.rows = rows;
  }
  return cards(next).length > MAX_ROWS ? { error: TOO_MANY_VARIANTS } : { model: next };
}

export function renameValue(m: Model, k: string, vk: string, text: string): Step {
  const t = text.trim();
  if (t === "") return { error: EMPTY_VALUE };
  const opt = m.options.find((o) => o.key === k);
  if (!opt) return { model: m };
  if (opt.values.some((v) => v.key !== vk && same(v.text, t))) return { error: DUPLICATE_VALUE };
  return {
    model: {
      ...m,
      options: m.options.map((o) => (o.key !== k ? o : { ...o, values: o.values.map((v) => (v.key === vk ? { ...v, text: t } : v)) })),
    },
  };
}

// The value leaves the option; its rows stop being sent until it is typed again. The last value cannot be removed.
export function removeValue(m: Model, k: string, vk: string): Model {
  return {
    ...m,
    options: m.options.map((o) => {
      const gone = o.key === k && o.values.length > 1 ? o.values.find((v) => v.key === vk) : undefined;
      return gone ? { ...o, values: o.values.filter((v) => v !== gone), retired: [...o.retired, gone] } : o;
    }),
  };
}

export function patchRow(m: Model, rk: string, patch: Partial<Row>): Model {
  return { ...m, rows: m.rows.map((r) => (r.key === rk ? { ...r, ...patch } : r)) };
}

export const removeRow = (m: Model, rk: string): Model => patchRow(m, rk, { removed: true });

// Unchanged when adding the row back would pass the limit.
export function addBack(m: Model, rk: string): Model {
  const next = patchRow(m, rk, { removed: false });
  return cards(next).length > MAX_ROWS ? m : next;
}

// The stock moves from the row that holds it to `to`: id, barcode, prices and stock go with it.
export function keepStockHere(m: Model, to: string): Model {
  const from = holderOf(m);
  const target = m.rows.find((r) => r.key === to);
  if (!from || !target || from.key === to) return m;
  const moved = (r: Row) => ({ id: r.id, price: r.price, costPrice: r.costPrice, piecePrice: r.piecePrice, barcode: r.barcode, inStock: r.inStock });
  const a = moved(from);
  const b = moved(target);
  return { ...m, rows: m.rows.map((r) => (r.key === from.key ? { ...r, ...b } : r.key === to ? { ...r, ...a } : r)) };
}

// "Apply to all": the price or cost for every row that is shown.
export function fillAll(m: Model, field: "price" | "costPrice", value: string): Model {
  const shown = new Set(cards(m).map((r) => r.key));
  return { ...m, rows: m.rows.map((r) => (shown.has(r.key) ? { ...r, [field]: value } : r)) };
}

// The combination that keeps the stock of a product that had no options. Only such stock can be moved.
export const holderOf = (m: Model): Row | undefined => (m.plainStocked && isTable(m) ? cards(m).find((r) => r.inStock) : undefined);

// The values typed in "Add a value" boxes that were not yet added (Enter, blur or Save adds them). The first refusal is returned.
export function commitTyped(m: Model, typed: Record<string, string>): Step {
  let cur = m;
  for (const o of m.options) {
    const text = (typed[o.key] ?? "").trim();
    if (text === "") continue;
    const step = addValue(cur, o.key, text);
    if ("error" in step) return step;
    cur = step.model;
  }
  return { model: cur };
}
