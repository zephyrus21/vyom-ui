import { cookies, headers } from "next/headers";
import { TryAgain } from "./TryAgain.tsx";
import { SignOutButton } from "./SignOutButton.tsx";
import { ThemeStyle } from "./ThemeStyle.tsx";
import { logFailure } from "@/lib/log.ts";
import { getBranding } from "@/lib/server-api.ts";
import { SHOP_COOKIE } from "@/lib/session.ts";
import { slug as slugSchema } from "@/shared/schemas.ts";
import { DEFAULT_THEME } from "@/shared/theme.ts";

// The notice is shown when the API is unwell, so branding gives up quickly and the notice shows without the shop's name.
const BRANDING_TIMEOUT_MS = 3_000;

// The shop the device last signed in to, if its code is still a known shop. Only the name and colours are read, as the login page reads them.
async function rememberedShop(): Promise<{ name: string; theme: typeof DEFAULT_THEME } | null> {
  const code = (await cookies()).get(SHOP_COOKIE)?.value ?? "";
  if (!slugSchema.safeParse(code).success) return null;
  try {
    const shop = await getBranding(code, await headers(), BRANDING_TIMEOUT_MS);
    return shop ? { name: shop.name, theme: shop.theme } : null;
  } catch (error) {
    logFailure("GET", "/public/shops/:slug", error);
    return null;
  }
}

// Shown when the session cannot be checked, for example a suspended shop. The message is the API's own.
export async function SessionNotice({ message }: { message: string }) {
  const shop = await rememberedShop();
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <ThemeStyle theme={shop?.theme ?? DEFAULT_THEME} />
      <div className="w-full max-w-[420px] rounded-[24px] border border-line bg-panel p-7 text-center shadow-card">
        {shop && <p className="mb-3 text-[16px] font-extrabold text-ink">{shop.name}</p>}
        <p role="alert" className="text-[15px] font-semibold text-ink">
          {message}
        </p>
        <div className="mt-6 flex flex-col items-center gap-3">
          <TryAgain className="min-h-11 rounded-xl border border-primary px-4 py-2.5 text-[14px] font-bold text-ink" />
          <SignOutButton />
        </div>
      </div>
    </main>
  );
}
