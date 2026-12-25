"use client";

import { useSession } from "@/components/system/SessionProvider.tsx";
import { CashBook, opensCashBook } from "@/components/feature/cashbook/CashBook.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { Sheet } from "@/components/ui/Page.tsx";

// The menu hides this page without a cash book right; this covers a typed address.
export default function CashBookPage() {
  const { me } = useSession();
  if (!opensCashBook(me.user)) {
    return (
      <Sheet>
        <p role="alert" className="text-[15px] font-medium text-ink">
          {ERROR_MESSAGES.FORBIDDEN}
        </p>
      </Sheet>
    );
  }
  return <CashBook />;
}
