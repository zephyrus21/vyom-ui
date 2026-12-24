"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { create } from "zustand";
import { BillView } from "@/components/feature/bills/BillView.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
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
  kindsFor,
  lineName,
  priceProblem,
  qtyProblem,
  refresh,
  removeLine,
  restoreLine,
  signedMoneyText,
  type BillSettings,
  type Cart as Bill,
  type CartLine,
  type Unit,
} from "@/lib/cart.ts";
import { billKey, changeBill, heldBills, syncBill, useBills, type HeldBill, type Where } from "@/lib/held-bills.ts";
import { ELSEWHERE, exchangeBodyOf, money, sendBill, setSend, shortfall, useSend } from "@/lib/payment.ts";
import type { BillingProduct, billingLinesResponse, billingProductsResponse, scanResponse } from "@/shared/billing-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import type { listsResponse, settingsResponse } from "@/shared/product-schemas.ts";
import { parseQty, formatQty } from "@/shared/decimal.ts";
import { exchangeBody, type billNumberResponse, type ReturnState } from "@/shared/return-schemas.ts";
import type { BranchRow } from "@/shared/schemas.ts";
import { BillDone } from "./BillDone.tsx";
import { Cart } from "./Cart.tsx";
import { ExchangeStrip } from "./ExchangeStrip.tsx";
import { HeldBills } from "./HeldBills.tsx";
import { OptionChooser } from "./OptionChooser.tsx";
import { PaymentDialog } from "./PaymentDialog.tsx";
import { ScanBox } from "./ScanBox.tsx";
import { Tiles } from "./Tiles.tsx";

type Shop = { settings: BillSettings; showTiles: boolean; units: Unit[]; categories: { id: string; name: string }[] };
type Notice = { tone: "ok" | "bad"; text: string } | null;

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

// The billing screen of the active branch. Another branch starts it afresh, with that branch's own bill.
export function Billing() {
  const branchId = useBranch((state) => state.activeBranchId);
  return branchId === null ? null : <Screen key={branchId} branchId={branchId} />;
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
  const [notice, setNotice] = useState<Notice>(null);
  const [changes, setChanges] = useState<string[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  // Codes no product has: each stays named until seen, whatever is scanned after it.
  const [unknown, setUnknown] = useState<string[]>([]);
  const [removed, setRemoved] = useState<{ line: CartLine; index: number } | null>(null);
  // `swap`: chosen from the exchange strip, so it takes what is still to be swapped of that line.
  const [choosing, setChoosing] = useState<{ row: BillingProduct; swap?: { qty: string; inPieces: boolean } } | null>(null);
  const [held, setHeld] = useState<HeldBill[]>(() => heldBills.list(where));
  const [showHeld, setShowHeld] = useState(false);
  const [paying, setPaying] = useState(false);
  // A past bill opened by its receipt, over the one being made.
  const [viewing, setViewing] = useState<string | null>(null);
  const canOpenBills = hasPermission(me.user, "bill.return") || hasPermission(me.user, "bill.history");
  // On a phone the bill opens over the products.
  const [billOpen, setBillOpen] = useState(false);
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
    const timer = setTimeout(() => setSearch(typed.trim()), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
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
    change((c) => {
      const now = refresh(c, [product], { currency, tax: isGst(c), asked: product.variants.map((v) => v.id) });
      said = now.changes;
      const next = addItem(now.cart, product, variantId, as);
      // addItem gives back the same cart when the bill is full. The line is the one this scan added or counted: for a typed price, the new one.
      full = next === now.cart;
      const line = full ? undefined : next.lines.findLast((l) => l.variantId === variantId && l.inPieces === (as.inPieces ?? false));
      if (line?.row.asksPrice) askPrice.current = line.key;
      if (line) text = `Added ${lineName(line)}${line.qty === "1" ? "" : `, ${line.qty} now`}.`;
      return next;
    });
    setChanges((list) => [...new Set([...list, ...said])]);
    setNotice(full ? { tone: "bad", text: `A bill can have up to 200 lines. ${product.name} was not added.` } : { tone: "ok", text });
  };

  // One at a time and in order, so a scan made while another is under way is kept.
  // What was typed by hand and is no barcode: the one product it finds, else why none of those found can be taken.
  const searched = async (search: string): Promise<BillingProduct | string | null> => {
    const { total, items } = await api<z.infer<typeof billingProductsResponse>>("GET", `/billing/products?${new URLSearchParams({ offset: "0", search })}`);
    if (total > 1) return "More than one product matches. Tap the one you want.";
    const only = items[0];
    return only === undefined ? null : only.variants.length > 1 ? "Choose the option." : only;
  };
  const noSuch = (error: unknown) => error instanceof ApiError && (error.code === "NOT_FOUND" || error.code === "VALIDATION");
  const openBill = async (code: string) => {
    if (!canOpenBills) {
      beep();
      return setNotice({ tone: "bad", text: `${code} looks like a bill's number. Someone who may take returns or see past bills can open it.` });
    }
    try {
      const { id } = await api<z.infer<typeof billNumberResponse>>("GET", `/bills/by-number?${new URLSearchParams({ number: code })}`);
      setViewing(id);
    } catch (error) {
      if (!noSuch(error)) throw error;
      beep();
      setNotice({ tone: "bad", text: `${code}: ${messageOf(error)}` });
    }
  };
  const lookUp = async (code: string, byHand: boolean) => {
    // A branch switched away from takes no more scans: the request would read the other branch's stock.
    if (useBranch.getState().activeBranchId !== branchId) return useDropped.setState((s) => ({ codes: [...s.codes, code] }));
    try {
      try {
        const found = await api<z.infer<typeof scanResponse>>("GET", `/billing/scan?${new URLSearchParams({ barcode: code })}`);
        add(found.product, found.variantId);
      } catch (error) {
        // A product first, so that a barcode shaped like a bill's number still sells.
        if (noSuch(error) && isBillCode(code)) return await openBill(code);
        // Digits alone are a barcode, whole or not at all.
        const match = byHand && noSuch(error) && !/^[0-9]+$/.test(code) ? await searched(code) : null;
        if (match === null) throw error;
        if (typeof match !== "string") return add(match, match.variants[0]!.id);
        beep();
        setNotice({ tone: "bad", text: match });
        // The words go back, so that what they match stays on screen.
        setTyped((now) => (now === "" ? code : now));
      }
    } catch (error) {
      if (noSuch(error)) {
        beep();
        setUnknown((list) => (list.includes(code) ? list : [...list, code]));
        // Words that are no barcode go back in the box, where the search shows what matches them.
        if (!/\d/.test(code)) setTyped((now) => (now === "" ? code : now));
      } else {
        beep();
        setFailed((list) => [...list, code]);
      }
    }
  };
  // Lookups still under way: payment waits for them.
  const waiting = useRef(0);
  const scan = (code: string, byHand = false) => {
    // A scan while the saved bill is shown starts the next one.
    if (done) newBill();
    setTyped("");
    setSearch("");
    setChoosing(null);
    waiting.current++;
    queue.current = queue.current.then(() => lookUp(code, byHand)).finally(() => void waiting.current--);
  };

  // Added from the search: its text has done its work.
  const addPicked = (product: BillingProduct, variantId: string, as?: { qty: string; inPieces: boolean }) => {
    add(product, variantId, as);
    setTyped("");
    setSearch("");
  };
  const pick = (row: BillingProduct) => (row.variants.length > 1 ? setChoosing({ row }) : addPicked(row, row.variants[0]!.id));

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

  const remove = (line: CartLine) => {
    setRemoved({ line, index: cart.lines.indexOf(line) });
    setNotice(null);
    change((c) => removeLine(c, line.key));
  };
  // Focus goes to Undo, so that it can be pressed at once and is read out.
  const undoRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (removed !== null) undoRef.current?.focus();
  }, [removed]);

  const clear = () => {
    change(() => EMPTY_CART);
    setRemoved(null);
    setChanges([]);
    setBillOpen(false);
  };

  const hold = () => {
    if (cart.lines.length === 0 || locked) return;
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
    if (syncBill(where)) return setNotice({ tone: "bad", text: ELSEWHERE });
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
    return noPrice ? `Enter the price of ${lineName(noPrice)}.` : null;
  };
  const pay = () => {
    if (shop === null || cart.lines.length === 0) return;
    if (locked) return setPaying(true);
    if (waiting.current > 0) return setNotice({ tone: "bad", text: "A scanned item is still being looked up. Try again in a moment." });
    const text = obstacle();
    if (text !== null) return setNotice({ tone: "bad", text });
    const exchange = exchangeFigures(cart, shop.settings);
    if (exchange) {
      if (exchange.stale || shortfall(cart, exchange) !== null) return;
      // Nothing to settle: there is no payment step.
      if (exchange.toPay === 0n && exchange.give === 0n) return saveEven();
    }
    setPaying(true);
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
      className={`rounded-xl border px-3 py-2 text-[14px] font-semibold text-ink [overflow-wrap:anywhere] ${notice.tone === "bad" ? "border-danger bg-danger-bg" : "border-line bg-surface"}`}
    >
      {notice.text}
    </p>
  );
  const failedLines = failed.length > 0 && (
    <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-danger bg-danger-bg px-3 py-2">
      <p className="min-w-0 flex-1 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">{`Couldn't look up ${failed.map((c) => `“${c}”`).join(", ")}. Check the connection.`}</p>
      <button
        type="button"
        onClick={() => {
          setFailed([]);
          failed.forEach((code) => scan(code));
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
      <p className="max-h-20 min-w-0 flex-1 overflow-y-auto text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">{unknown.map((c) => `No product has the barcode “${c}”.`).join(" ")}</p>
      <button type="button" onClick={() => setUnknown([])} className={secondaryButton}>
        OK, seen
      </button>
    </div>
  );
  const droppedLines = dropped.length > 0 && (
    <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-danger bg-danger-bg px-3 py-2">
      <p className="max-h-20 min-w-0 flex-1 overflow-y-auto text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
        {`${dropped.map((c) => `“${c}”`).join(", ")} ${dropped.length === 1 ? "wasn't" : "weren't"} added, because the branch was changed. Scan again on the right bill.`}
      </p>
      <button type="button" onClick={() => useDropped.setState({ codes: [] })} className={secondaryButton}>
        OK
      </button>
    </div>
  );
  const messages = (
    <div className="space-y-2 empty:hidden">
      {closed && <p className="text-[14px] font-semibold text-danger">{CLOSED}</p>}
      {unsaved && (
        <p role="alert" className="text-[13px] font-semibold text-danger">
          {NOT_SAVED}
        </p>
      )}
      {changes.length > 0 && (
        <div role="alert" className="max-h-32 overflow-y-auto rounded-xl bg-warn-bg px-3 py-2 text-[13px] font-semibold text-warn [overflow-wrap:anywhere]">
          {changes.map((text) => (
            <p key={text}>{text}</p>
          ))}
          <button type="button" onClick={() => setChanges([])} className="min-h-11 underline">
            OK
          </button>
        </div>
      )}
      {removed !== null && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="min-w-0 flex-1 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">{`Removed ${lineName(removed.line)}.`}</p>
          <button
            ref={undoRef}
            type="button"
            onClick={() => {
              change((c) => restoreLine(c, removed.line, removed.index));
              setRemoved(null);
              boxRef.current?.focus({ preventScroll: true });
            }}
            className={secondaryButton}
          >
            Undo
          </button>
        </div>
      )}
      {failedLines}
      {unknownLines}
      {noticeLine}
      {locked && (
        <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3 py-2 text-[14px] font-semibold text-ink">
          {cart.exchange ? UNANSWERED_EXCHANGE : UNANSWERED}
        </p>
      )}
      {droppedLines}
    </div>
  );

  const count = cart.lines.length;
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

  return (
    <div className="min-w-0">
      <div className="min-w-0 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-5">
        <div className="min-w-0 space-y-3">
          <h1 className="sr-only text-2xl font-extrabold text-ink lg:not-sr-only">Billing</h1>
          {/* In this column, so that the bill beside it starts at the top of a wide screen. */}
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
          <ScanBox value={typed} onChange={setTyped} onScan={scan} boxRef={boxRef} off={(paying && !done) || viewing !== null} onBroken={(text) => setNotice({ tone: "bad", text })} readingRef={readingRef} />
          {loadError !== null && (
            <div className="flex flex-wrap items-center gap-3">
              <p role="alert" className="text-[14px] font-semibold text-ink">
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
          {shop !== null && (
            <div className={billOpen ? "hidden lg:block" : ""}>
              <Tiles search={search} showTiles={shop.showTiles} categories={shop.categories} currency={currency} onPick={pick} />
            </div>
          )}
        </div>
        {shop !== null && (
          <div className={`${billOpen ? "mt-3" : "hidden"} min-w-0 lg:sticky lg:top-[85px] lg:mt-0 lg:block`}>
            <Cart
              cart={cart}
              settings={shop.settings}
              units={shop.units}
              currency={currency}
              canDiscount={canDiscount}
              heldCount={held.length}
              blocked={closed && !locked}
              locked={locked}
              messages={messages}
              open={billOpen}
              onChange={change}
              onRemove={remove}
              onScan={scan}
              onHeld={() => setShowHeld(true)}
              onHold={hold}
              onPay={pay}
              onBack={() => setBillOpen(false)}
            />
          </div>
        )}
      </div>

      {shop !== null && !billOpen && (
        <div data-testid="bill-bar" className="sticky bottom-[75px] z-20 -mx-4 mt-3 space-y-2 border-t border-line bg-panel px-4 py-2 lg:hidden">
          {failedLines}
          {unknownLines}
          {noticeLine}
          {droppedLines}
          {locked && <p className="text-[13px] font-semibold text-danger">{cart.exchange ? "The exchange got no answer. Tap View bill, then Open exchange." : "The last payment got no answer. Open the bill."}</p>}
          {changes.length > 0 && <p className="text-[13px] font-semibold text-warn">Something on the bill changed. Open it to see.</p>}
          {unsaved && <p className="text-[13px] font-semibold text-danger">{NOT_SAVED}</p>}
          <button
            type="button"
            onClick={() => setBillOpen(true)}
            className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 rounded-xl bg-primary px-4 py-2 text-[15px] font-bold text-on-primary"
          >
            <span>{`${count === 1 ? "1 item" : `${count} items`} · View bill${held.length > 0 ? ` · ${held.length} held` : ""}`}</span>
            <span className="num min-w-0 text-lg [overflow-wrap:anywhere]">{bar}</span>
          </button>
        </div>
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
            setChoosing(null);
            addPicked(choosing.row, variantId, choosing.swap);
          }}
          onClose={() => setChoosing(null)}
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
            onClose={() => setPaying(false)}
          />
        )
      )}
    </div>
  );
}
