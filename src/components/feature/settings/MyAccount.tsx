"use client";

import { useSession } from "@/components/system/SessionProvider.tsx";
import { roleLabel } from "@/shared/permissions.ts";
import { ChangePasswordForm } from "./ChangePasswordForm.tsx";

export function MyAccount() {
  const { me } = useSession();
  return (
    <div className="space-y-5">
      <section aria-labelledby="my-account" className="rounded-[20px] border border-line bg-panel p-5 shadow-card">
        <h2 id="my-account" className="text-lg font-bold text-ink">
          My account
        </h2>
        <dl className="mt-4 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-3 text-[14px]">
          <dt className="font-semibold text-ink-muted">Name</dt>
          <dd className="text-ink [overflow-wrap:anywhere]">{me.user.name}</dd>
          <dt className="font-semibold text-ink-muted">User ID</dt>
          <dd className="text-ink [overflow-wrap:anywhere]">{me.user.userId}</dd>
          <dt className="font-semibold text-ink-muted">Role</dt>
          <dd className="text-ink [overflow-wrap:anywhere]">{roleLabel(me.user)}</dd>
          <dt className="font-semibold text-ink-muted">Shop</dt>
          <dd className="text-ink [overflow-wrap:anywhere]">{me.shop.name}</dd>
        </dl>
      </section>
      <section aria-labelledby="change-password" className="rounded-[20px] border border-line bg-panel p-5 shadow-card">
        <h2 id="change-password" className="text-lg font-bold text-ink">
          Change password
        </h2>
        <p className="mt-1 mb-5 text-[13px] text-ink-muted">Changing it signs you out of your other devices.</p>
        <ChangePasswordForm forced={false} />
      </section>
    </div>
  );
}
