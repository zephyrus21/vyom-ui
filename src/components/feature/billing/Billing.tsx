"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronUp, Loader2, Minus, Plus } from "lucide-react";
import type { z } from "zod";
import { create } from "zustand";
import { BillView } from "@/components/feature/bills/BillView.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Sheet, useWide } from "@/components/ui/Page.tsx";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { ApiError, api, messageOf } from "@/lib/api.ts";
import { isBillCode } from "@/lib/bill-code.ts";
import { beep } from "@/components/feature/stock/scanKeys.ts";
import { POINTS_TAKEN, loyaltyOf, pointsTaken } from "@/lib/loyalty.ts";
import type { Occasion } from "@/shared/loyalty.ts";
import { useBranch } from "@/lib/branch-store.ts";
import {
  EMPTY_CART,
  addItem,
  billKindOf,
  billParts,
  cartTotals,
  exchangeFigures, loyaltyFigures,
  itemsText,
  linePrice,
  kindsFor,
  lineName,
  priceProblem,
  qtyOf,
  qtyProblem,
  refresh,
  removeLine,
  restoreLine,
  setLine,
  signedMoneyText,
  stepQty,
  type BillSettings,
  type Cart as Bill,
  type CartLine,
  type Unit,
} from "@/lib/cart.ts";
import { billKey, changeBill, heldBills, syncBill, useBills, type HeldBill, type Where } from "@/lib/held-bills.ts";
import { chooseMatch, typedQty } from "@/lib/typed.ts";
import { ELSEWHERE, billBodyOf, exchangeBodyOf, money, sendBill, setSend, shortfall, useSend, type Method } from "@/lib/payment.ts";
import { MAX_BILL_LINES, billBody, type BillingProduct, type billingLinesResponse, type billingProductsResponse, type scanResponse } from "@/shared/billing-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import type { listsResponse, settingsResponse } from "@/shared/product-schemas.ts";
import { parseQty, formatQty } from "@/shared/decimal.ts";
import { exchangeBody, type billNumberResponse, type ReturnState } from "@/shared/return-schemas.ts";
import type { BranchRow } from "@/shared/schemas.ts";
import { ProductThumb } from "@/components/ui/ProductThumb.tsx";
import { toneOf } from "@/lib/tone.ts";
import { useCamera } from "./camera.ts";
import { CameraScan } from "./CameraScan.tsx";
import { BillDone } from "./BillDone.tsx";
import { Cart } from "./Cart.tsx";
import { ExchangeStrip } from "./ExchangeStrip.tsx";
import { HeldBills } from "./HeldBills.tsx";
import { OptionChooser } from "./OptionChooser.tsx";
import { PaymentDialog } from "./PaymentDialog.tsx";
import { ScanBox } from "./ScanBox.tsx";
import { Tiles } from "./Tiles.tsx";

type Shop = { settings: BillSettings; showTiles: boolean; units: Unit[]; categories: { id: string; name: string }[] };
// A way of payment tapped on the bill, or the customer button: the payment step opens with it chosen.
type Quick = Method | "customer";
// "added": on a phone it is only read out, the bill's bar and the tile show it.
type Notice = { tone: "ok" | "bad" | "added"; text: string } | null;

const SEARCH_WAIT_MS = 250;
const CLOSED = "This branch is closed. Ask the owner to open it before you make a bill.";
const UNCHECKED = "The prices on this bill couldn't be checked. They are checked again at payment.";
const TAKEN_OFF = "The discounts were taken off: you can't give discounts.";
const POINTS_OFF = "The points were taken off: you can't use points.";
const NOT_SAVED = "This device can't save the bill. It stays here until you close or reload the page.";

const UNANSWERED = "The last payment for this bill got no answer, so it may have been saved. The bill is kept as it was. Open the payment to try again.";

const UNANSWERED_EXCHANGE = "This exchange got no answer, so it may have been saved. It is kept as it was. Open it to try again.";

// Codes scanned on a branch that was left before they were looked up. The next screen names them.
const useDropped = create<{ codes: string[] }>(() => ({ codes: [] }));

// What typed text finds, for the list, the line beside the box and Enter alike: the product to add, why none of those
// found can be taken, or nothing. `words`: what the list searches. `barcode`: the text is one, and the scan takes it.
type Found = { product: BillingProduct; qty: string; words: string; barcode: boolean } | string | null;

async function find(text: string): Promise<Found> {
  // Digits alone are a barcode, whole or not at all.
  if (/^[0-9]+$/.test(text)) return null;
  const listed = (search: string) => api<z.infer<typeof billingProductsResponse>>("GET", `/billing/products?${new URLSearchParams({ offset: "0", search })}`);
  // One word with a digit in it is more likely a code than a name: only a single match is taken.
  if (/\d/.test(text) && !/\s/.test(text)) {
    const { total, items } = await listed(text);
    if (total > 1) return "More than one product matches. Tap the one you want.";
    const only = items[0];
    if (only === undefined) return null;
    return only.variants.length > 1 ? "Choose the option." : { product: only, qty: "1", words: text, barcode: false };
  }
  const typed = typedQty(text);
  const [whole, part] = await Promise.all([listed(text), typed ? listed(typed.words) : null]);
  const match = chooseMatch(text, whole.items, part?.items ?? []);
  if (!match) return null;
  const words = typed && match.product === part?.items[0] ? typed.words : text;
  return { ...match, words, barcode: whole.items.some((p) => p.variants.some((v) => v.barcode === text)) };
}

// What a product's tile says of the bill: how much of it, or in how many lines when packs and pieces are both on it.
function onBill(lines: CartLine[]): Record<string, string> {
  const by = new Map<string, CartLine[]>();
  for (const line of lines) by.set(line.row.id, [...(by.get(line.row.id) ?? []), line]);
  return Object.fromEntries(
    [...by].map(([id, of]) => {
      const sum = of.reduce((n, l) => n + (qtyOf(l) ?? 0n), 0n);
      const mixed = of.some((l) => l.inPieces !== of[0]!.inPieces);
      return [id, mixed || sum === 0n ? (of.length === 1 ? "1 line" : `${of.length} lines`) : formatQty(sum)];
    }),
  );
}

// The billing screen of the active branch. Another branch starts it afresh, with that branch's own bill.
export function Billing() {
  const branchId = useBranch((state) => state.activeBranchId);
  return branchId === null ? <Sheet>{null}</Sheet> : <Screen key={branchId} branchId={branchId} />;
}

function Screen({ branchId }: { branchId: string }) {
  const { me } = useSession();
  const currency = me.shop.currency;
  const [where] = useState<Where>(() => ({ shopId: me.shop.id, branchId }));
  const branch = me.branches.find((b) => b.id === branchId);
  const closed = branch !== undefined && !branch.isOpen && me.user.role !== "Owner";
  const canDiscount = hasPermission(me.user, "bill.discount");
  const canRedeem = hasPermission(me.user, "loyalty.redeem");
  const cart = useBills((state) => state.bills[billKey(where)]) ?? EMPTY_CART;
  const unsaved = useBills((state) => state.unsaved);

  const [shop, setShop] = useState<Shop | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  // What Enter would do with `text`; gone as soon as the box holds something else.
  const [found, setFound] = useState<{ text: string; match: Found } | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [changes, setChanges] = useState<string[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  // What is said of codes that nothing was added for: it stays until seen, whatever is scanned after it.
  const [unknown, setUnknown] = useState<string[]>([]);
  const [removed, setRemoved] = useState<{ line: CartLine; index: number; discount: Bill["discount"] } | null>(null);
  // The bill that Clear took away, for Undo: until the next one is begun.
  const [cleared, setCleared] = useState<Bill | null>(null);
  if (cleared !== null && (cart.lines.length > 0 || cart.exchange)) setCleared(null);
  // `swap`: chosen from the exchange strip, so it takes what is still to be swapped of that line.
  const [choosing, setChoosing] = useState<{ row: BillingProduct; swap?: { qty: string; inPieces: boolean } } | null>(null);
  const [held, setHeld] = useState<HeldBill[]>(() => heldBills.list(where));
  const [showHeld, setShowHeld] = useState(false);
  const [paying, setPaying] = useState(false);
  // The way the payment step starts with: chosen from the bill's buttons. Else the last one used on this device.
  const [startWith, setStartWith] = useState<Quick | undefined>(undefined);
  // Discount boxes that can't be read, by key: "bill", or "line:" and the line's key.
  const [troubles, setTroubles] = useState<Record<string, string>>({});
  const trouble = (key: string, problem: string | null) =>
    setTroubles((t) => {
      const next = { ...t };
      if (problem === null) delete next[key];
      else next[key] = problem;
      return next;
    });
  // A past bill opened by its receipt, over the one being made.
  const [viewing, setViewing] = useState<string | null>(null);
  const canOpenBills = hasPermission(me.user, "bill.return") || hasPermission(me.user, "bill.history");
  // On a phone the bill is a sheet over the products. No [role=dialog]: a scan still goes to the bill while it is open.
  const [billOpen, setBillOpen] = useState(false);
  const covered = !useWide() && billOpen;
  useEffect(() => {
    if (!covered) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && document.querySelector('[role="dialog"]') === null) setBillOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [covered]);
  // The camera, opened by the scan button of the menus. It does not open by itself when one comes back to this page.
  const camera = useCamera((state) => state.open);
  const closeCamera = () => useCamera.setState({ open: false });
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      // Not at once: in development a page is taken away and put back as it opens.
      setTimeout(() => here.current || useCamera.setState({ open: false }));
    };
  }, []);
  // The line that was added to last, which the camera shows.
  const [latest, setLatest] = useState<string | null>(null);
  const boxRef = useRef<HTMLInputElement>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const settings = useRef<BillSettings | null>(null);

  const key = billKey(where);
  // A bill that was sent and has no answer can't be changed: it can only be sent again.
  const pendingNow = () => !!useBills.getState().bills[key]?.pending;
  const locked = !!cart.pending;
  const sending = useSend((state) => state.byKey[key]);
  const done = sending?.done;
  const dropped = useDropped((state) => state.codes);
  const change = (next: (cart: Bill) => Bill) => changeBill(where, (c) => (c.pending ? c : next(c)));
  const isGst = (c: Bill) => settings.current !== null && billKindOf(c, settings.current) === "gst";

  // The products on the bill as they are now. Says what changed.
  const reprice = async (): Promise<string[]> => {
    if (pendingNow()) return [];
    // What the old bill allows, and each swap's price, as they are now.
    const exchange = useBills.getState().bills[billKey(where)]?.exchange;
    if (exchange) {
      const state = await api<ReturnState>("GET", `/bills/${exchange.state.billId}/return`);
      change((c) => (c.exchange?.state.billId === state.billId ? { ...c, exchange: { ...c.exchange, state } } : c));
    }
    // The number's points and offer as they are now.
    const kept = useBills.getState().bills[billKey(where)];
    if (kept?.loyalty && !kept.exchange) {
      const { phone } = kept.loyalty;
      // Not read: the lines are checked all the same, and the payment dialog looks the number up again.
      const answer = await api<{ customer: { loyalty?: { points: number; offer: Occasion | null } } | null }>("POST", "/customers/lookup", { phone }).catch(() => null);
      const now = answer?.customer?.loyalty;
      if (answer) change((c) => (c.loyalty?.phone === phone ? { ...c, loyalty: now ? { phone, ...now, use: c.loyalty.use } : undefined } : c));
    }
    const asked = [...new Set((useBills.getState().bills[billKey(where)] ?? EMPTY_CART).lines.map((l) => l.variantId))];
    if (asked.length === 0) return [];
    const { items } = await api<z.infer<typeof billingLinesResponse>>("POST", "/billing/lines", { variantIds: asked });
    let said: string[] = [];
    change((c) => {
      const next = refresh(c, items, { currency, tax: isGst(c), asked });
      said = next.changes;
      return next.cart;
    });
    setChanges((list) => [...new Set([...list, ...said])]);
    return said;
  };

  const readShop = async (): Promise<void> => {
    const [s, branches, lists] = await Promise.all([
      api<z.infer<typeof settingsResponse>>("GET", "/shop/settings"),
      api<BranchRow[]>("GET", "/branches"),
      api<z.infer<typeof listsResponse>>("GET", "/lists"),
    ]);
    const here = branches.find((b) => b.id === branchId);
    settings.current = {
      pricesIncludeGst: s.pricesIncludeGst,
      roundBills: s.roundBills,
      sellWithoutStock: s.sellWithoutStock,
      kinds: here ? kindsFor(here) : ["normal"],
      stateCode: here?.gstStateCode ?? "",
      loyalty: loyaltyOf(s),
    };
    setShop({ settings: settings.current, showTiles: s.showTiles, units: lists.units, categories: lists.categories });
  };

  const unchecked = () => setNotice({ tone: "bad", text: UNCHECKED });
  const load = () =>
    readShop().then(
      () => reprice().catch(unchecked),
      (error: unknown) => setLoadError(messageOf(error)),
    );

  // Reads the stored bill into memory. A discount this person can't give comes off, whenever that is so: except while a
  // payment has no answer, whose request stays as it was sent.
  useEffect(() => {
    changeBill(where, (c) => {
      if (c.pending || canDiscount || (!c.discount && !c.lines.some((l) => l.discount))) return c;
      setChanges((list) => [...new Set([...list, TAKEN_OFF])]);
      return { ...c, discount: null, lines: c.lines.map((l) => ({ ...l, discount: null })) };
    });
    // The same for points typed on a held bill by someone who may use them.
    changeBill(where, (c) => {
      if (c.pending || canRedeem || !c.loyalty?.use) return c;
      setChanges((list) => [...new Set([...list, POINTS_OFF])]);
      return { ...c, loyalty: { ...c.loyalty, use: "" } };
    });
    // And for points that can no longer be used, however that came about: a refusal, a held bill, a reload.
    changeBill(where, (c) => {
      const rates = shop?.settings.loyalty;
      if (c.pending || !rates || !c.loyalty?.use) return c;
      const now = loyaltyFigures(c, shop.settings);
      if (!now || now.usable) return c;
      setChanges((list) => [...new Set([...list, pointsTaken(now.points, rates)])]);
      return { ...c, loyalty: { ...c.loyalty, use: "" } };
    });
  }, [where, canDiscount, canRedeem, cart, shop]);

  // Another tab may have changed the held bills, or cleared their customers at a sign-in.
  useEffect(() => {
    const reread = () => setHeld(heldBills.list(where));
    window.addEventListener("storage", reread);
    return () => window.removeEventListener("storage", reread);
  }, [where]);

  useEffect(() => {
    void load();
    // Once: the screen is made afresh for another branch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A request this device could not keep would be lost with the page.
  useEffect(() => {
    if (!locked || !unsaved) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [locked, unsaved]);

  useEffect(() => {
    const text = typed.trim();
    let live = true;
    const timer = setTimeout(() => {
      setSearch(text);
      // Where this fails the list says so, and Enter tries again.
      if (text !== "")
        find(text).then(
          (match) => live && setFound({ text, match }),
          () => {},
        );
    }, SEARCH_WAIT_MS);
    return () => {
      live = false;
      clearTimeout(timer);
      setFound(null);
    };
  }, [typed]);

  // The line whose price box gets the cursor once it is drawn; not on a touch screen, whose keyboard would cover the page.
  const askPrice = useRef<string | null>(null);
  // Set by the scan box: a scan is arriving, and the cursor must not move under it.
  const readingRef = useRef<(() => boolean) | null>(null);
  useEffect(() => {
    const line = askPrice.current;
    askPrice.current = null;
    if (line !== null && !readingRef.current?.() && typeof window.matchMedia === "function" && window.matchMedia("(pointer: fine)").matches) document.getElementById(`line-${line}-price`)?.focus();
  }, [cart]);

  const add = (product: BillingProduct, variantId: string, as: { qty?: string; inPieces?: boolean } = {}) => {
    if (pendingNow()) return setNotice({ tone: "bad", text: `${product.name} was not added: ${cart.exchange ? "the exchange" : "the last payment"} got no answer. Settle it first.` });
    let said: string[] = [];
    let text = "";
    let full = false;
    let problem: string | null = null;
    let added: string | null = null;
    change((c) => {
      const now = refresh(c, [product], { currency, tax: isGst(c), asked: product.variants.map((v) => v.id) });
      said = now.changes;
      const next = addItem(now.cart, product, variantId, as);
      // addItem gives back the same cart when the bill is full. The line is the one this scan added or counted: for a typed price, the new one.
      full = next === now.cart;
      const line = full ? undefined : next.lines.findLast((l) => l.variantId === variantId && l.inPieces === (as.inPieces ?? false));
      if (line?.row.asksPrice) askPrice.current = line.key;
      if (line) {
        added = line.key;
        text = `Added ${lineName(line)}${line.qty === "1" ? "" : `, ${line.qty} now`}.`;
        // A typed quantity stays as it was typed; what the line's own box would say of it is said here too.
        problem = as.qty === undefined ? null : qtyProblem(line, shop?.units ?? []);
      }
      return next;
    });
    setLatest(added);
    setChanges((list) => [...new Set([...list, ...said])]);
    setNotice(full ? { tone: "bad", text: `A bill can have up to 200 lines. ${product.name} was not added.` } : problem === null ? { tone: "added", text } : { tone: "bad", text: `${text} ${problem}` });
  };

  // One at a time and in order, so a scan made while another is under way is kept.
  const noSuch = (error: unknown) => error instanceof ApiError && (error.code === "NOT_FOUND" || error.code === "VALIDATION");
  const openBill = async (code: string) => {
    if (!canOpenBills) {
      beep();
      return setNotice({ tone: "bad", text: `${code} looks like a bill's number. Someone who may take returns or see past bills can open it.` });
    }
    try {
      const { id } = await api<z.infer<typeof billNumberResponse>>("GET", `/bills/by-number?${new URLSearchParams({ number: code })}`);
      setViewing(id);
      // Else it would see the same receipt again as soon as the bill is closed.
      closeCamera();
    } catch (error) {
      if (!noSuch(error)) throw error;
      beep();
      setNotice({ tone: "bad", text: `${code}: ${messageOf(error)}` });
    }
  };
  // Lets the look-ups go on once the chooser that one of them opened is closed, however it is closed.
  const chooserClosed = useRef<() => void>(undefined);
  const closeChooser = () => {
    setChoosing(null);
    chooserClosed.current?.();
  };
  useEffect(() => () => chooserClosed.current?.(), []);
  // Which of the codes that failed were typed by hand, to be tried again as such.
  const typedByHand = useRef(new Set<string>());
  const lookUp = async (code: string, byHand: boolean, known?: Found) => {
    // A branch switched away from takes no more scans: the request would read the other branch's stock.
    if (useBranch.getState().activeBranchId !== branchId) return useDropped.setState((s) => ({ codes: [...s.codes, code] }));
    try {
      try {
        const found = await api<z.infer<typeof scanResponse>>("GET", `/billing/scan?${new URLSearchParams({ barcode: code })}`);
        add(found.product, found.variantId);
      } catch (error) {
        // A product first, so that a barcode shaped like a bill's number still sells.
        if (noSuch(error) && isBillCode(code)) return await openBill(code);
        // What the screen already showed for this text, else looked up now.
        const match = byHand && noSuch(error) ? (known !== undefined ? known : await find(code)) : null;
        if (match === null) throw error;
        if (typeof match !== "string") {
          const { product, qty } = match;
          // The next look-up waits, so that its chooser does not take this one's place.
          if (product.variants.length > 1)
            return new Promise<void>((resolve) => {
              chooserClosed.current = resolve;
              setChoosing({ row: product, swap: { qty, inPieces: false } });
            });
          return add(product, product.variants[0]!.id, { qty });
        }
        beep();
        setNotice({ tone: "bad", text: match });
        // The words go back, so that what they match stays on screen.
        setTyped((now) => (now === "" ? code : now));
      }
    } catch (error) {
      if (noSuch(error)) {
        beep();
        // A product for own use is there, but not to be sold: the API's text names it.
        const said = error instanceof ApiError && error.details?.ownUse === true ? error.message : `No product has the barcode “${code}”.`;
        setUnknown((list) => (list.includes(said) ? list : [...list, said]));
        // Words that are no barcode go back in the box, where the search shows what matches them.
        if (!/\d/.test(code)) setTyped((now) => (now === "" ? code : now));
      } else {
        beep();
        if (byHand) typedByHand.current.add(code);
        else typedByHand.current.delete(code);
        setFailed((list) => [...list, code]);
      }
    }
  };
  // Lookups still under way: payment waits for them.
  const waiting = useRef(0);
  const scan = (code: string, byHand = false) => {
    // A scan while the saved bill is shown starts the next one.
    if (done) newBill();
    const known = byHand && found?.text === code ? found.match : undefined;
    setLatest(null);
    setTyped("");
    setSearch("");
    closeChooser();
    waiting.current++;
    queue.current = queue.current.then(() => lookUp(code, byHand, known)).finally(() => void waiting.current--);
  };

  // Added from the search: its text has done its work.
  const addPicked = (product: BillingProduct, variantId: string, as?: { qty: string; inPieces: boolean }) => {
    add(product, variantId, as);
    setTyped("");
    setSearch("");
  };
  // A tap on the outlined product does what Enter would: it takes the typed quantity.
  const pick = (row: BillingProduct) => {
    const asTyped = next?.product.id === row.id ? { qty: next.qty, inPieces: false } : undefined;
    return row.variants.length > 1 ? setChoosing({ row, swap: asTyped }) : addPicked(row, row.variants[0]!.id, asTyped);
  };

  // Minus and plus of the list of products, for one that is on the bill in one line. The last one off takes the line with it,
  // as its own button does, with Undo.
  const only = new Map<string, CartLine | null>();
  for (const line of cart.lines) only.set(line.row.id, only.has(line.row.id) ? null : line);
  const stepped = new Set([...only].flatMap(([id, line]) => (line === null ? [] : [id])));
  const step = (productId: string, by: 1 | -1) => {
    const line = only.get(productId);
    if (line) stepLine(line, by);
  };

  const stepLine = (line: CartLine, by: 1 | -1) => {
    if (pendingNow()) return setNotice({ tone: "bad", text: `${lineName(line)} was not changed: ${cart.exchange ? "the exchange" : "the last payment"} got no answer. Settle it first.` });
    // By the line as it is in the store: two quick taps count twice.
    const now = useBills.getState().bills[key]?.lines.find((l) => l.key === line.key);
    if (!now) return;
    if (by === -1 && (qtyOf(now) ?? 0n) <= 1_000n) return remove(now);
    change((c) => setLine(c, now.key, { qty: stepQty(now.qty, by) }));
  };

  // The options of a product that came back. One tap puts it on the new bill.
  const otherOption = async (lineNo: number) => {
    const now = useBills.getState().bills[key];
    const old = now?.exchange?.state.lines.find((l) => l.lineNo === lineNo);
    const came = now?.exchange?.back.find((b) => b.lineNo === lineNo);
    if (!old || !came || pendingNow()) return;
    let product: BillingProduct | undefined;
    try {
      const { items } = await api<z.infer<typeof billingLinesResponse>>("POST", "/billing/lines", { variantIds: [old.variantId] });
      product = items.find((p) => p.id === old.productId);
    } catch {
      beep();
      return setNotice({ tone: "bad", text: `Couldn't read the options of ${old.name}. Check the connection and try again.` });
    }
    if (!product) return setNotice({ tone: "bad", text: `${old.name} can't be listed as it was sold. Search for what goes out.` });
    const taken = billParts(useBills.getState().bills[key]!, settings.current!).reduce((n, p) => (p.swapOf === lineNo ? n + p.qty : n), 0n);
    const left = parseQty(came.qty) - taken;
    const swap = { qty: left > 0n ? formatQty(left) : "1", inPieces: old.inPieces && product.packSize !== null };
    if (product.variants.length === 1) return addPicked(product, product.variants[0]!.id, swap);
    setChoosing({ row: product, swap });
  };

  const leave = () => {
    const held = cart.exchange?.heldFirst ? " The bill you were making is under Held." : "";
    clear();
    setNotice({ tone: "ok", text: `Exchange left. Nothing was saved.${held}` });
  };

  if (sending?.refused !== undefined && !paying) setPaying(true);

  // The saved bill is put away. The cart was emptied when the answer came.
  const newBill = () => {
    setSend(key, null);
    setPaying(false);
    setRemoved(null);
    setChanges([]);
    setNotice(null);
    setBillOpen(false);
  };

  // Undo can be pressed at once, and is read out. It is in the bill, over the phone's bar and on the camera: only the one in
  // sight takes the focus.
  useEffect(() => {
    if (removed !== null) document.querySelectorAll<HTMLElement>("[data-undo]").forEach((undo) => undo.focus());
  }, [removed]);
  const remove = (line: CartLine) => {
    // Only the only line takes the bill's discount with it; otherwise the discount stays and Undo has nothing to bring back.
    setRemoved({ line, index: cart.lines.indexOf(line), discount: cart.lines.length === 1 ? cart.discount : null });
    setNotice(null);
    change((c) => removeLine(c, line.key));
  };

  const clear = () => {
    change(() => EMPTY_CART);
    setRemoved(null);
    setChanges([]);
    setBillOpen(false);
  };

  const clearBill = () => {
    if (waiting.current > 0) return setNotice({ tone: "bad", text: "A scanned item is still being looked up. Try again in a moment." });
    if (syncBill(where)) return setNotice({ tone: "bad", text: ELSEWHERE });
    clear();
    setNotice(null);
    setCleared(cart);
  };

  const hold = () => {
    if (cart.lines.length === 0 || locked) return;
    if (waiting.current > 0) return setNotice({ tone: "bad", text: "A scanned item is still being looked up. Try again in a moment." });
    const trouble = discountTrouble();
    if (trouble !== null) return setNotice({ tone: "bad", text: trouble });
    if (syncBill(where)) return setNotice({ tone: "bad", text: ELSEWHERE });
    const result = heldBills.hold(where, cart);
    if (result !== "ok") {
      const text = result === "full" ? "20 bills are already held. Take one back or delete one first." : "The bill couldn't be held on this device. It stays here.";
      return setNotice({ tone: "bad", text });
    }
    clear();
    setHeld(heldBills.list(where));
    setNotice({ tone: "ok", text: "Bill held." });
    boxRef.current?.focus({ preventScroll: true });
  };

  // The bill on screen, if any, is held in place of the one taken back.
  const take = (id: string) => {
    setShowHeld(false);
    if (cart.exchange) return setNotice({ tone: "bad", text: "Finish or leave the exchange first." });
    if (locked) return setNotice({ tone: "bad", text: "Settle the payment that got no answer first." });
    if (waiting.current > 0) return setNotice({ tone: "bad", text: "A scanned item is still being looked up. Try again in a moment." });
    if (syncBill(where)) return setNotice({ tone: "bad", text: ELSEWHERE });
    const trouble = discountTrouble();
    if (trouble !== null) return setNotice({ tone: "bad", text: trouble });
    const back = heldBills.take(where, id);
    if (back === null) return setNotice({ tone: "bad", text: "That held bill couldn't be taken back." });
    if (cart.lines.length > 0 && heldBills.hold(where, cart) !== "ok") {
      heldBills.hold(where, back);
      return setNotice({ tone: "bad", text: "The bill on screen couldn't be held, so nothing was changed." });
    }
    change(() => (back.loyalty ? { ...back, loyalty: { ...back.loyalty, unread: true } } : back));
    setHeld(heldBills.list(where));
    setRemoved(null);
    setChanges([]);
    setNotice(null);
    setBillOpen(true);
    void reprice().catch(unchecked);
  };

  // Why payment can't be taken now, or null.
  const obstacle = (): string | null => {
    if (closed) return CLOSED;
    const badQty = cart.lines.find((l) => qtyProblem(l, shop!.units) !== null);
    if (badQty) return `Check the quantity of ${lineName(badQty)}.`;
    const noPrice = cart.lines.find((l) => priceProblem(l) !== null);
    if (noPrice) return `Enter the price of ${lineName(noPrice)}.`;
    return discountTrouble();
  };
  // A discount box that can't be read would take the full price, and Hold or Take would lose its text: those wait for it.
  const discountTrouble = (): string | null => {
    if (troubles.bill !== undefined) return `Check the discount on the bill: ${troubles.bill}`;
    const badDiscount = cart.lines.find((l) => troubles[`line:${l.key}`] !== undefined);
    return badDiscount ? `Check the discount on ${lineName(badDiscount)}: ${troubles[`line:${badDiscount.key}`]}` : null;
  };
  const pay = (how?: Quick) => {
    if (shop === null || cart.lines.length === 0) return;
    // A locked bill keeps the way it was sent with: Open payment does not choose one.
    if (locked || pendingNow()) return setPaying(true);
    // The payment step opened below starts with this way.
    setStartWith(how);
    if (waiting.current > 0) return setNotice({ tone: "bad", text: "A scanned item is still being looked up. Try again in a moment." });
    const text = obstacle();
    if (text !== null) return setNotice({ tone: "bad", text });
    const exchange = exchangeFigures(cart, shop.settings);
    if (exchange) {
      if (exchange.stale || shortfall(cart, exchange) !== null) return;
      // Nothing to settle: there is no payment step.
      if (exchange.toPay === 0n && exchange.give === 0n) return saveEven();
    }
    // Cash, UPI or Card saves at once, unless the payment step has something to settle: a customer, nothing to pay, or a
    // bill the form would not send as it stands.
    if ((how === "cash" || how === "upi" || how === "card") && !cart.customer && cartTotals(cart, shop.settings).total !== 0n && saveNow(how)) return;
    setPaying(true);
  };

  // The bill is paid in one way and sent as it stands; the done screen shows. False when the payment step must open.
  const saveNow = (method: Method): boolean => {
    // The store, not the screen: a second tap comes before the screen has changed, and that one is `pendingNow` above.
    if (syncBill(where) || useBills.getState().bills[key] !== cart) {
      setNotice({ tone: "bad", text: ELSEWHERE });
      return true;
    }
    const total = cartTotals(cart, shop!.settings).total;
    const body = billBody.safeParse(billBodyOf(cart, shop!.settings, { amounts: { [method]: total }, received: "", letGo: null, note: "", requestKey: crypto.randomUUID() }));
    if (!body.success) return false;
    change((c) => ({ ...c, pending: { body: body.data, at: Date.now(), userId: me.user.id, userName: me.user.name } }));
    setPaying(true);
    void sendBill(where, false);
    return true;
  };

  // An even swap is saved as it stands. The payment dialog shows how it goes, and takes a refusal.
  const saveEven = () => {
    if (syncBill(where) || useBills.getState().bills[key] !== cart) return setNotice({ tone: "bad", text: ELSEWHERE });
    const body = exchangeBody.safeParse(
      exchangeBodyOf(cart, shop!.settings, { amounts: {}, received: "", letGo: null, note: "", requestKey: crypto.randomUUID(), give: null, method: null }),
    );
    // The payment form names what is wrong with a field.
    if (!body.success) return setPaying(true);
    change((c) => ({ ...c, pending: { body: body.data, at: Date.now(), userId: me.user.id, userName: me.user.name } }));
    setPaying(true);
    void sendBill(where, false);
  };

  const noticeLine = notice !== null && (
    <p
      role={notice.tone === "bad" ? "alert" : "status"}
      className={`rounded-xl border px-3 py-2 text-[14px] font-medium text-ink [overflow-wrap:anywhere] ${notice.tone === "bad" ? "border-danger bg-danger-bg" : "border-line bg-surface"} ${notice.tone === "added" ? "sr-only" : ""}`}
    >
      {notice.text}
    </p>
  );
  const failedLines = failed.length > 0 && (
    <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-danger bg-danger-bg px-3 py-2">
      <p className="min-w-0 flex-1 text-[14px] font-medium text-ink [overflow-wrap:anywhere]">{`Couldn't look up ${failed.map((c) => `“${c}”`).join(", ")}. Check the connection.`}</p>
      <button
        type="button"
        onClick={() => {
          setFailed([]);
          failed.forEach((code) => scan(code, typedByHand.current.has(code)));
        }}
        className={secondaryButton}
      >
        Try again
      </button>
      <button type="button" onClick={() => setFailed([])} className={secondaryButton}>
        Forget
      </button>
    </div>
  );
  const unknownLines = unknown.length > 0 && (
    <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-danger bg-danger-bg px-3 py-2">
      <p className="max-h-20 min-w-0 flex-1 overflow-y-auto text-[14px] font-medium text-ink [overflow-wrap:anywhere]">{unknown.join(" ")}</p>
      <button type="button" onClick={() => setUnknown([])} className={secondaryButton}>
        OK, seen
      </button>
    </div>
  );
  const droppedLines = dropped.length > 0 && (
    <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-danger bg-danger-bg px-3 py-2">
      <p className="max-h-20 min-w-0 flex-1 overflow-y-auto text-[14px] font-medium text-ink [overflow-wrap:anywhere]">
        {`${dropped.map((c) => `“${c}”`).join(", ")} ${dropped.length === 1 ? "wasn't" : "weren't"} added, because the branch was changed. Scan again on the right bill.`}
      </p>
      <button type="button" onClick={() => useDropped.setState({ codes: [] })} className={secondaryButton}>
        OK
      </button>
    </div>
  );
  const clearedLine = cleared !== null && (
    <div className="flex flex-wrap items-center gap-2">
      <p role="status" className="min-w-0 flex-1 text-[14px] font-medium text-ink">
        Bill cleared.
      </p>
      {/* As with a removed line, Undo can be pressed at once. */}
      <button
        autoFocus
        type="button"
        onClick={() => {
          change((c) => (c.lines.length > 0 || c.exchange ? c : cleared));
          setCleared(null);
          void reprice().catch(unchecked);
          boxRef.current?.focus({ preventScroll: true });
        }}
        className={secondaryButton}
      >
        Undo
      </button>
    </div>
  );
  const removedLine = removed !== null && (
    <div className="flex flex-wrap items-center gap-2">
      <p role="status" className="min-w-0 flex-1 text-[14px] font-medium text-ink [overflow-wrap:anywhere]">{`Removed ${lineName(removed.line)}.`}</p>
      <button
        data-undo
        type="button"
        onClick={() => {
          // The only line took the bill's discount with it: both come back.
          change((c) => ({ ...restoreLine(c, removed.line, removed.index), discount: c.lines.length === 0 ? removed.discount : c.discount }));
          // Another item was added since: the line comes back without the discount that went with it, and it is said.
          if (removed.discount !== null && cart.lines.length > 0) setNotice({ tone: "bad", text: "The bill's discount is not back: it went with the only line." });
          setRemoved(null);
          boxRef.current?.focus({ preventScroll: true });
        }}
        className={secondaryButton}
      >
        Undo
      </button>
    </div>
  );
  const messages = (
    <div className="space-y-2 empty:hidden">
      {closed && <p className="text-[14px] font-medium text-danger">{CLOSED}</p>}
      {unsaved && (
        <p role="alert" className="text-[13px] font-medium text-danger">
          {NOT_SAVED}
        </p>
      )}
      {changes.length > 0 && (
        <div role="alert" className="max-h-32 overflow-y-auto rounded-xl bg-warn-bg px-3 py-2 text-[13px] font-medium text-warn [overflow-wrap:anywhere]">
          {changes.map((text) => (
            <p key={text}>{text}</p>
          ))}
          <button type="button" onClick={() => setChanges([])} className="min-h-11 underline">
            OK
          </button>
        </div>
      )}
      {clearedLine}
      {removedLine}
      {failedLines}
      {unknownLines}
      {noticeLine}
      {locked && (
        <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3 py-2 text-[14px] font-medium text-ink">
          {cart.exchange ? UNANSWERED_EXCHANGE : UNANSWERED}
        </p>
      )}
      {droppedLines}
    </div>
  );

  const count = cart.lines.length;
  const lastLine = cart.lines.find((l) => l.key === latest);
  // The line beside the box: only where Enter will do just that.
  const shown = found !== null && found.text === search && typeof found.match === "object" ? found.match : null;
  const next = shown !== null && !shown.barcode && found!.text === typed.trim() && !isBillCode(found!.text) && !locked && count < MAX_BILL_LINES ? shown : null;
  const hint = next === null ? "" : `${next.product.variants.length > 1 ? "asks which option, then adds" : "adds"} ${next.qty} × ${next.product.name}`;
  const exchange = shop === null ? null : exchangeFigures(cart, shop.settings);
  const bar = !exchange
    ? shop && signedMoneyText(cartTotals(cart, shop.settings).total, currency)
    : count === 0
      ? "Add what goes out"
      : shortfall(cart, exchange) !== null
      ? `Still to add ${money(exchange.give, currency)}`
      : exchange.toPay > 0n
      ? `To pay ${money(exchange.toPay, currency)}`
      : exchange.give > 0n
        ? `To give ${money(exchange.give, currency)}`
        : "Nothing to pay";

  // On the page's grey: the products, and the bill at the right in a panel, as other pages show a detail. A phone shows
  // the products, with the bill floating over them: a bar, and a sheet once that is tapped.
  return (
    <div className="fills-window flex min-w-0 flex-1 flex-col lg:min-h-0 lg:flex-row lg:gap-[22px] lg:overflow-hidden lg:px-[max(20px,calc((100%-1360px)/2))]">
      <div
        className={`relative flex min-w-0 flex-col p-3.5 lg:flex-1 lg:scroll-pt-24 lg:overflow-y-auto lg:-ml-1.5 lg:px-1.5 lg:pt-1 lg:pb-3 flex-1`}
      >
        <div className="min-w-0">
          <div className="mb-3 min-w-0 empty:hidden lg:mb-4">
            {cart.exchange && (
              <ExchangeStrip
                exchange={cart.exchange}
                currency={currency}
                locked={locked}
                started={cart.lines.length > 0}
                onOption={(lineNo) => void otherOption(lineNo)}
                onLeave={leave}
              />
            )}
          </div>
          {/* Stays at the top as the products scroll; it covers the sheet's padding above it too. */}
          <div className="min-w-0 space-y-3 lg:sticky lg:-top-1 lg:z-10 lg:-mx-1.5 lg:-mt-1 lg:bg-surface lg:px-1.5 lg:pt-1 lg:pb-2">
            <ScanBox value={typed} onChange={setTyped} onScan={scan} hint={hint} boxRef={boxRef} off={(paying && !done) || viewing !== null} onBroken={(text) => setNotice({ tone: "bad", text })} readingRef={readingRef} />
            {loadError !== null && (
              <div className="flex flex-wrap items-center gap-3">
                <p role="alert" className="text-[14px] font-medium text-ink">
                  {loadError}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setLoadError(null);
                    void load();
                  }}
                  className={secondaryButton}
                >
                  Try again
                </button>
              </div>
            )}
            {shop === null && loadError === null && (
              <p className="flex items-center gap-2 text-[14px] text-ink-muted">
                <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
              </p>
            )}
          </div>
          {shop !== null && (
            <div inert={covered}>
              <Tiles search={shown?.words ?? typedQty(search)?.words ?? search} showTiles={shop.showTiles} categories={shop.categories} currency={currency} counts={onBill(cart.lines)} stepped={stepped} first={next?.product ?? null} onPick={pick} onStep={step} />
            </div>
          )}
        </div>

        {shop !== null && !billOpen && (
          <div data-testid="bill-bar" className="sticky bottom-[calc(var(--dock)+40px)] z-20 mt-auto space-y-2 pt-3 lg:hidden">
            {notice?.tone === "added" && noticeLine}
            <div className="space-y-2 rounded-2xl bg-panel p-2 shadow-card empty:hidden">
              {clearedLine}
              {removedLine}
              {failedLines}
              {unknownLines}
              {notice?.tone !== "added" && noticeLine}
              {droppedLines}
              {locked && <p className="text-[13px] font-medium text-danger">{cart.exchange ? "The exchange got no answer. Tap View bill, then Open exchange." : "The last payment got no answer. Open the bill."}</p>}
              {changes.length > 0 && <p className="text-[13px] font-medium text-warn">Something on the bill changed. Open it to see.</p>}
              {unsaved && <p className="text-[13px] font-medium text-danger">{NOT_SAVED}</p>}
            </div>
            {(count > 0 || held.length > 0 || !!cart.exchange || locked) && (
              <button
                type="button"
                aria-expanded={false}
                aria-label={`${itemsText(cart.lines)}, view bill, ${bar}${held.length > 0 ? `, ${held.length} held` : ""}`}
                onClick={() => setBillOpen(true)}
                className="dark-panel on-dark press flex min-h-[62px] w-full items-center gap-3 rounded-[18px] px-4 py-2 text-left shadow-lg"
              >
                {count > 0 && (
                  <span aria-hidden className="num grid h-7 min-w-7 shrink-0 place-items-center rounded-full bg-glow px-[7px] font-bold text-deep">
                    {itemsText(cart.lines).split(" ")[0]}
                  </span>
                )}
                <span className="min-w-0 flex-1 font-semibold">
                  View bill
                  {held.length > 0 && <span className="font-normal text-ink-muted">{`, ${held.length} held`}</span>}
                </span>
                <span className="num max-w-[55%] text-right text-[25px] font-bold leading-tight [overflow-wrap:anywhere]">{bar}</span>
                <ChevronUp size={22} aria-hidden className="shrink-0" />
              </button>
            )}
          </div>
        )}
      </div>

      {covered && <div data-bill-behind aria-hidden onClick={() => setBillOpen(false)} className="fixed inset-0 z-[69] touch-none bg-black/50" />}
      {shop !== null && (
        <div className={`${billOpen ? "flex" : "hidden"} bill-panel min-w-0 flex-col overflow-y-auto bg-panel max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-[70] max-lg:mx-auto max-lg:max-h-[90dvh] max-lg:max-w-[560px] max-lg:overscroll-contain max-lg:rounded-t-[22px] max-lg:shadow-card max-lg:transition-[translate] max-lg:duration-200 max-lg:starting:translate-y-10 motion-reduce:transition-none lg:relative lg:mt-1 lg:mb-4 lg:flex lg:w-[var(--bill-w)] lg:flex-none lg:rounded-[18px] lg:shadow-sm lg:ring-1 lg:ring-line`}>
          <Cart
            cart={cart}
            settings={shop.settings}
            units={shop.units}
            categories={shop.categories}
            currency={currency}
            canDiscount={canDiscount}
            heldCount={held.length}
            blocked={closed && !locked}
            locked={locked}
            messages={messages}
            open={billOpen}
            reading={() => !!readingRef.current?.()}
            onChange={change}
            onRemove={remove}
            onScan={scan}
            onTrouble={trouble}
            onHeld={() => setShowHeld(true)}
            onClear={clearBill}
            onHold={hold}
            canUdhaar={hasPermission(me.user, "credit.give")}
            onPay={pay}
            onBack={() => setBillOpen(false)}
          />
        </div>
      )}

      {camera && shop !== null && viewing === null && choosing === null && !paying && (
        <CameraScan onScan={scan} onClose={closeCamera} done={count === 0 ? "Done" : `Done, ${itemsText(cart.lines)}${exchange ? "" : ` for ${bar}`}`}>
          <div className="space-y-2">
            <p role="status" className="sr-only">
              {lastLine && `${lineName(lastLine)}, ${lastLine.qty} on the bill`}
            </p>
            {closed && <p className="text-[14px] font-medium text-danger">{CLOSED}</p>}
            {failedLines}
            {unknownLines}
            {removedLine}
            {notice !== null && notice.tone !== "added" && noticeLine}
            {lastLine !== undefined && (
              <div className="flex items-center gap-3">
                <ProductThumb productId={lastLine.row.id} name={lastLine.row.name} photoVersion={lastLine.row.photoVersion} size={58} tone={toneOf(lastLine.row.categoryId, shop.categories)} />
                <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="inline-flex items-center gap-1.5 rounded-tag bg-success-bg px-2 py-0.5 text-[13px] font-semibold text-success">
                    <Check size={14} aria-hidden />
                    Added
                  </span>
                  <span className="block text-lg leading-tight font-semibold">{lineName(lastLine)}</span>
                  <span className="block text-sm text-ink-muted">{[linePrice(lastLine) !== null && signedMoneyText(linePrice(lastLine)!, currency), lastLine.row.countsStock && `${lastLine.row.variants.find((v) => v.id === lastLine.variantId)?.packs ?? "0"} in stock`].filter(Boolean).join(", ")}</span>
                </p>
                <span className="flex shrink-0 items-center rounded-[14px] bg-tint">
                  <button type="button" aria-label="One less" onClick={() => stepLine(lastLine, -1)} className="press grid h-12 w-11 place-items-center rounded-[14px]">
                    <Minus size={18} aria-hidden />
                  </button>
                  <span className="num min-w-7 px-0.5 text-center text-lg font-bold">{lastLine.qty}</span>
                  <button type="button" aria-label="One more" onClick={() => stepLine(lastLine, 1)} className="press grid h-12 w-11 place-items-center rounded-[14px] bg-primary text-on-primary">
                    <Plus size={19} aria-hidden />
                  </button>
                </span>
              </div>
            )}
          </div>
        </CameraScan>
      )}
      {viewing !== null && (
        <BillView
          billId={viewing}
          onClose={() => setViewing(null)}
          // The bill on screen was held for it.
          onExchange={() => {
            setHeld(heldBills.list(where));
            setRemoved(null);
            setChanges([]);
            setNotice(null);
          }}
        />
      )}
      {choosing !== null && (
        <OptionChooser
          row={choosing.row}
          currency={currency}
          onChoose={(variantId) => {
            closeChooser();
            addPicked(choosing.row, variantId, choosing.swap);
          }}
          onClose={closeChooser}
        />
      )}
      {showHeld && shop !== null && (
        <HeldBills
          bills={held}
          settings={shop.settings}
          currency={currency}
          timezone={me.shop.timezone}
          onTake={take}
          onDelete={(id) => {
            heldBills.remove(where, id);
            setHeld(heldBills.list(where));
          }}
          onClose={() => setShowHeld(false)}
        />
      )}
      {done ? (
        <BillDone bill={done} returned={sending?.returned} held={sending?.held} stays={sending?.stays} onClose={newBill} />
      ) : (
        paying &&
        shop !== null && (
          <PaymentDialog
            start={startWith}
            cart={cart}
            settings={shop.settings}
            units={shop.units}
            where={where}
            takenOff={changes.includes(TAKEN_OFF) ? TAKEN_OFF : null}
            pointsOff={changes.findLast((text) => text.startsWith(POINTS_TAKEN)) ?? null}
            refresh={async () => {
              await readShop();
              return reprice();
            }}
            onMissed={(code) => {
              beep();
              setUnknown((list) => [...list, `“${code}” was scanned while a bill was being saved, and not added. Scan it again.`]);
            }}
            onClose={() => setPaying(false)}
          />
        )
      )}
    </div>
  );
}
