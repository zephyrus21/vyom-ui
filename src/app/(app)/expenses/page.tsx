"use client";

import { Expenses } from "@/components/feature/expenses/Expenses.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";

// The menu hides this page without an expense right; this covers a typed address.
export default function ExpensesPage() {
  const { me } = useSession();
  if (!(["expense.view", "expense.create", "expense.pay", "expense.cancel"] as const).some((key) => hasPermission(me.user, key))) {
    return (
      <p role="alert" className="rounded-[20px] border border-line bg-panel p-6 text-[15px] font-semibold text-ink">
        {ERROR_MESSAGES.FORBIDDEN}
      </p>
    );
  }
  return <Expenses />;
}
