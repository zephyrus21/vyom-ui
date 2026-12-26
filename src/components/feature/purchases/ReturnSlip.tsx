"use client";

// The slip that goes with goods back to their supplier, on a roll or on A4, with prices or without.
import { useEffect, useState } from "react";
import { PrintBar } from "@/components/feature/bills/PrintBar.tsx";
import { CELL, NUM } from "@/components/feature/bills/A4Invoice.tsx";
import { Row, Rule, Slip } from "@/components/feature/bills/Receipt.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api } from "@/lib/api.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import { hasPermission } from "@/shared/permissions.ts";
import type { SupplierReturnDetail } from "@/shared/purchase-schemas.ts";
import type { BranchRow } from "@/shared/schemas.ts";

type Props = { detail: SupplierReturnDetail; billDate: string; branch?: BranchRow; priced: boolean; paper: 80 | 58 | "a4" };

export function SupplierSlip({ detail: row, billDate, branch, priced, paper }: Props) {
  const { me } = useSession();
  const { currency, name } = me.shop;
  const m = (amount: string) => money(amount, currency);
  const lines = row.lines.map((l) => ({ no: l.lineNo, name: l.name, qty: `${Number(l.qty)} ${l.unitName}`, value: priced && l.value !== undefined ? m(l.value) : "" }));
  const total = priced && row.value !== undefined ? m(row.value) : null;
  // Where they don't give all that was paid, what they do give.
  const gives = total !== null && row.less !== undefined && Number(row.valueOff ?? 0) > 0 ? m(row.less) : null;
  const shop = [...(row.branchName !== name ? [row.branchName] : []), branch?.address, branch?.phone && `Phone: ${branch.phone}`, branch?.gstin && `GSTIN: ${branch.gstin}`].filter((x): x is string => !!x);
  const facts: [string, string][] = [
    ["No.", row.number],
    ["Date", dayText(row.onDate)],
    ["To", row.supplierName],
    ["Purchase", row.purchaseNumber],
    row.billNo ? ["Their bill", `${row.billNo}, ${dayText(billDate)}`] : ["Bought on", dayText(billDate)],
  ];
  const head = (
    <>
      <div className="text-[15px] font-extrabold">{name}</div>
      {shop.map((t) => (
        <div key={t}>{t}</div>
      ))}
      <div className="mt-1 text-[13px] font-extrabold uppercase">Goods returned</div>
      {row.undone && <div className="border-2 border-black py-0.5 font-extrabold">Undone</div>}
    </>
  );
  const sign = <div className="mt-8 border-t border-black pt-1 text-center">Received by</div>;

  if (paper !== "a4") {
    return (
      <Slip width={paper}>
        <div className="text-center">{head}</div>
        <Rule />
        {facts.map(([label, value]) => (
          // A name can be long: the label keeps its width.
          <div key={label} className="flex items-start gap-x-2">
            <span className="shrink-0">{label}</span>
            <span className="ml-auto min-w-0 text-right">{value}</span>
          </div>
        ))}
        <Rule />
        {lines.map((l) => (
          <div key={l.no} className="mb-1">
            <div className="font-bold">{l.name}</div>
            <Row label={l.qty} value={l.value} />
          </div>
        ))}
        {total !== null && (
          <>
            <Rule />
            <Row label="Value" value={total} strong />
            {gives && <Row label="They give" value={gives} />}
          </>
        )}
        <Rule />
        <div>{`Reason: ${row.reason}`}</div>
        {sign}
      </Slip>
    );
  }
  return (
    <div className="invoice mx-auto w-[190mm] bg-white text-[9pt] leading-snug tabular-nums text-black [overflow-wrap:anywhere]">
      <div className="text-center">{head}</div>
      <div className="mt-2 border border-black p-1">
        {facts.map(([label, value]) => (
          <div key={label}>{`${label}: ${value}`}</div>
        ))}
      </div>
      <table className="mt-2 w-full border-collapse">
        <thead>
          <tr>
            <th className={`${CELL} text-left`}>Goods</th>
            <th className={NUM}>Quantity</th>
            {total !== null && <th className={NUM}>Value</th>}
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.no} className="break-inside-avoid">
              <td className={`${CELL} w-full [overflow-wrap:anywhere]`}>{l.name}</td>
              <td className={NUM}>{l.qty}</td>
              {total !== null && <td className={NUM}>{l.value}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="break-inside-avoid">
        {total !== null && (
          <div className="mt-1 text-right font-extrabold">
            <div>{`Value ${total}`}</div>
            {gives && <div>{`They give ${gives}`}</div>}
          </div>
        )}
        <div className="mt-2">{`Reason: ${row.reason}`}</div>
        <div className="ml-auto w-[60mm]">{sign}</div>
      </div>
    </div>
  );
}

// One return's slip and printing. It is read as it is now.
export function SlipView({ returnId, billDate, notice = null, onClose }: { returnId: string; billDate: string; notice?: string | null; onClose: () => void }) {
  const { me } = useSession();
  const [priced, setPriced] = useState(true);
  const [detail, setDetail] = useState<SupplierReturnDetail | null>(null);
  const may = hasPermission(me.user, "items.cost") && detail?.value !== undefined;
  const [branch, setBranch] = useState<BranchRow>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let newest = true;
    api<SupplierReturnDetail>("GET", `/supplier-returns/${returnId}`).then(
      (read) => newest && (setDetail(read), setFailed(false)),
      () => newest && setFailed(true),
    );
    return () => {
      newest = false;
    };
  }, [returnId, attempt]);
  // The branch's address is a help only.
  const branchId = detail?.branchId;
  useEffect(() => {
    if (branchId === undefined) return;
    let newest = true;
    api<BranchRow[]>("GET", "/branches").then(
      (all) => newest && setBranch(all.find((b) => b.id === branchId)),
      () => {},
    );
    return () => {
      newest = false;
    };
  }, [branchId]);

  const slip = (paper: 80 | 58 | "a4") => <SupplierSlip detail={detail!} billDate={billDate} branch={branch} priced={may && priced} paper={paper} />;
  return (
    <Modal title={detail ? `Slip ${detail.number}` : "Slip"} onClose={onClose}>
      <div className="space-y-4">
        {notice !== null && (
          <p role="alert" className="rounded-2xl bg-warn-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
            {notice}
          </p>
        )}
        {failed && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-[14px] font-semibold text-ink">
              The slip could not be loaded.
            </p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="min-h-11 text-[14px] font-medium text-ink underline">
              Try again
            </button>
          </div>
        )}
        {may && (
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] font-medium text-ink">
            <input type="checkbox" className="!h-5 !w-5 shrink-0 accent-primary-ink" checked={priced} onChange={(e) => setPriced(e.target.checked)} />
            With prices
          </label>
        )}
        {detail === null && !failed && <p className="text-[14px] text-ink-muted">Loading…</p>}
        {detail !== null && (
          <>
            <div className="overflow-x-auto rounded-[18px] bg-white">{slip(80)}</div>
            <PrintBar slip={slip} />
          </>
        )}
      </div>
    </Modal>
  );
}
