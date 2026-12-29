"use client";

// The label stuck on the thing: its number, its name and the number as a barcode, on the receipt printer's paper.
import { BillBarcode } from "@/components/feature/bills/BillBarcode.tsx";
import { PrintBar } from "@/components/feature/bills/PrintBar.tsx";
import { Slip } from "@/components/feature/bills/Receipt.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { assetNo } from "@/shared/asset-rules.ts";

function Label({ no, name, width }: { no: number; name: string; width: 80 | 58 }) {
  return (
    <Slip width={width}>
      <div className="text-center">
        <div className="text-[13px] font-bold">{name}</div>
        {/* 3 and 4 printer dots to a bar at 203 dpi; the longest number still fits the roll. */}
        <BillBarcode number={assetNo(no)} module={width === 80 ? 0.5 : 0.375} />
      </div>
    </Slip>
  );
}

export function AssetLabel({ no, name, onClose }: { no: number; name: string; onClose: () => void }) {
  return (
    <Modal title={`Label · ${assetNo(no)}`} onClose={onClose}>
      <div className="space-y-4">
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <Label no={no} name={name} width={80} />
        </div>
        {/* A label is always for the roll: A4 chosen for bills prints the wide one. */}
        <PrintBar slip={(paper) => <Label no={no} name={name} width={paper === 58 ? 58 : 80} />} />
      </div>
    </Modal>
  );
}
