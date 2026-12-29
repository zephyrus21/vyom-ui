"use client";

import { VyomAi } from "@/components/feature/ai/VyomAi.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Sheet } from "@/components/ui/Page.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";

// The top bar hides its button without ai.use; this covers a typed address.
export default function AiPage() {
  const { me } = useSession();
  if (!hasPermission(me.user, "ai.use")) {
    return (
      <Sheet>
        <p role="alert" className="text-[15px] font-medium text-ink">
          {ERROR_MESSAGES.FORBIDDEN}
        </p>
      </Sheet>
    );
  }
  return <VyomAi />;
}
