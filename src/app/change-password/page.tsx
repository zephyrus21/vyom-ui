import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/AuthCard.tsx";
import { ChangePasswordForm } from "@/components/feature/settings/ChangePasswordForm.tsx";
import { SessionNotice } from "@/components/system/SessionNotice.tsx";
import { ThemeStyle } from "@/components/system/ThemeStyle.tsx";
import { messageOf } from "@/lib/api.ts";
import { logFailure } from "@/lib/log.ts";
import { getMe } from "@/lib/server-api.ts";
import type { Me } from "@/shared/schemas.ts";

export default async function ChangePasswordPage() {
  const incoming = await headers();
  let me: Me | null;
  try {
    me = await getMe(incoming);
  } catch (error) {
    logFailure("GET", "/me", error);
    return <SessionNotice message={messageOf(error)} />;
  }
  if (!me) redirect("/login");

  const forced = me.user.mustChangePassword;
  return (
    <>
      <ThemeStyle theme={me.shop.theme} />
      <AuthCard
        shop={me.shop}
        title={forced ? "Choose a new password" : "Change password"}
        subtitle={forced ? "Someone else set your password. Choose your own to continue." : undefined}
      >
        <ChangePasswordForm forced={forced} />
        {!forced && (
          <Link href="/settings" className="mt-5 flex min-h-11 items-center justify-center text-[14px] font-semibold text-ink-muted underline">
            Back to settings
          </Link>
        )}
      </AuthCard>
    </>
  );
}
