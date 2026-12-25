"use client";

import { Expenses } from "@/components/feature/expenses/Expenses.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { Sheet } from "@/components/ui/Page.tsx";

// The menu hides this page without an expense right; this covers a typed address.
export default function ExpensesPage() {
  const { me } = useSession();
  if (!(["expense.view", "expense.create", "expense.pay", "expense.cancel"] as const).some((key) => hasPermission(me.user, key))) {
    return (
      <Sheet>
        <p role="alert" className="text-[15px] font-medium text-ink">
          {ERROR_MESSAGES.FORBIDDEN}
        </p>
      </Sheet>
    );
  }
  return <Expenses />;
}
