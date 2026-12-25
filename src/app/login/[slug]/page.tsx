import { headers } from "next/headers";
import { TryAgain } from "@/components/system/TryAgain.tsx";
import { AuthCard } from "@/components/auth/AuthCard.tsx";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { LoginForm } from "@/components/auth/LoginForm.tsx";
import { ShopCodeForm } from "@/components/auth/ShopCodeForm.tsx";
import { messageOf } from "@/lib/api.ts";
import { logFailure } from "@/lib/log.ts";
import { getBranding } from "@/lib/server-api.ts";
import { slug as slugSchema } from "@/shared/schemas.ts";

export default async function ShopLoginPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const incoming = await headers();
  let shop;
  try {
    shop = slugSchema.safeParse(slug).success ? await getBranding(slug, incoming) : null;
  } catch (error) {
    logFailure("GET", "/public/shops/:slug", error);
    return (
      <AuthCard shop={null} title="Try again" subtitle={messageOf(error)}>
        <TryAgain className={`${secondaryButton} w-full`} />
      </AuthCard>
    );
  }

  if (!shop) {
    return (
      <AuthCard
        shop={null}
        title="Shop not found"
        subtitle="We couldn't find a shop with that code. Check the code and try again."
      >
        <ShopCodeForm />
      </AuthCard>
    );
  }

  return (
    <AuthCard shop={shop} title={shop.name} subtitle={shop.tagline || "Sign in to continue."}>
      <LoginForm slug={shop.slug} />
    </AuthCard>
  );
}
