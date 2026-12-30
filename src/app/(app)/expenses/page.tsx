"use client";

import { useSearchParams } from "next/navigation";
import { Expenses } from "@/components/feature/expenses/Expenses.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { Sheet } from "@/components/ui/Page.tsx";

// The menu hides this page without an expense right; this covers a typed address.
export default function ExpensesPage() {
  const { me } = useSession();
  // `?state=waiting` and `?do=add` are the dashboard's ways here.
  const params = useSearchParams();
  if (!(["expense.view", "expense.create", "expense.pay", "expense.cancel"] as const).some((key) => hasPermission(me.user, key))) {
    return (
      <Sheet>
        <p role="alert" className="text-[15px] font-medium text-ink">
          {ERROR_MESSAGES.FORBIDDEN}
        </p>
      </Sheet>
    );
  }
  // Keyed: the top's "Needs you" leads here from this page too.
  return <Expenses key={params.get("state")} state={params.get("state") === "waiting" ? "waiting" : ""} add={params.get("do") === "add"} />;
}
