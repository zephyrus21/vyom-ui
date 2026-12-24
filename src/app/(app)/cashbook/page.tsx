"use client";

import { useSession } from "@/components/system/SessionProvider.tsx";
import { CashBook, cashTabs } from "@/components/feature/cashbook/CashBook.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";

// The menu hides this page without a cash book right; this covers a typed address.
export default function CashBookPage() {
  const { me } = useSession();
  if (cashTabs(me.user).length === 0) {
    return (
      <p role="alert" className="rounded-[20px] border border-line bg-panel p-6 text-[15px] font-semibold text-ink">
        {ERROR_MESSAGES.FORBIDDEN}
      </p>
    );
  }
  return <CashBook />;
}
