import { AuthCard } from "@/components/auth/AuthCard.tsx";
import { AdminLoginForm } from "@/components/feature/admin/AdminLoginForm.tsx";
import { ThemeStyle } from "@/components/system/ThemeStyle.tsx";
import { DEFAULT_THEME } from "@/shared/theme.ts";

export const metadata = { title: "Platform admin sign in · Vyom" };

// Platform admins sign in here. Shop staff use their shop's login page, and their sessions never open this area.
export default function AdminLoginPage() {
  return (
    <>
      <ThemeStyle theme={DEFAULT_THEME} />
      <AuthCard shop={null} title="Platform admin" subtitle="Sign in to manage shops in Vyom.">
        <AdminLoginForm />
      </AuthCard>
    </>
  );
}
