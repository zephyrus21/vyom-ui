import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/AuthCard.tsx";
import { ShopCodeForm } from "@/components/auth/ShopCodeForm.tsx";
import { SHOP_COOKIE } from "@/lib/session.ts";
import { logFailure } from "@/lib/log.ts";
import { getBranding } from "@/lib/server-api.ts";
import { slug as slugSchema } from "@/shared/schemas.ts";

export default async function LoginIndexPage() {
  // The cookie came from the browser, so it is used only when it has the shape of a shop code.
  const remembered = (await cookies()).get(SHOP_COOKIE)?.value ?? "";
  if (slugSchema.safeParse(remembered).success) {
    const incoming = await headers();
    let known = false;
    try {
      known = (await getBranding(remembered, incoming)) !== null;
    } catch (error) {
      logFailure("GET", "/public/shops/:slug", error);
      known = false;
    }
    if (known) redirect(`/login/${remembered}`);
  }

  return (
    <AuthCard shop={null} title="Sign in" subtitle="Enter your shop code to continue.">
      <ShopCodeForm />
    </AuthCard>
  );
}
