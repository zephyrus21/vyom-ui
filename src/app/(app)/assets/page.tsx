"use client";

import { Assets } from "@/components/feature/assets/Assets.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Sheet } from "@/components/ui/Page.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";

// The menu hides this page without assets.view; this covers a typed address. The filters live in the address, which
// is how the dashboard's cards and lines open it.
export default function AssetsPage() {
  const { me } = useSession();
  if (!hasPermission(me.user, "assets.view")) {
    return (
      <Sheet>
        <p role="alert" className="text-[15px] font-medium text-ink">
          {ERROR_MESSAGES.FORBIDDEN}
        </p>
      </Sheet>
    );
  }
  return <Assets />;
}
