"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ScanBarcode } from "lucide-react";
import { useCamera } from "@/components/feature/billing/camera.ts";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { hasPermission } from "@/shared/permissions.ts";

/** The large round button of both menus. With a mouse it goes to Billing's scan box, for a scanner; else it opens the camera. */
export function ScanButton({ className }: { className: string }) {
  const { me } = useSession();
  const onBilling = usePathname() === "/billing";
  if (!hasPermission(me.user, "bill.create")) return null;
  return (
    <Link
      href="/billing"
      aria-label="Scan"
      title="Scan"
      onClick={(event) => {
        event.currentTarget.focus(); // a tap does not on an iPhone, and the camera gives the focus back here
        if (onBilling) event.preventDefault();
        if (!window.matchMedia?.("(pointer: fine)").matches) useCamera.setState({ open: true });
        else if (onBilling) document.getElementById("bill-scan")?.focus();
      }}
      className={`on-dark press grid shrink-0 place-items-center rounded-full bg-primary text-on-primary shadow-lg ring-[6px] ring-deep ${className}`}
    >
      <ScanBarcode size={30} strokeWidth={1.9} aria-hidden />
    </Link>
  );
}
