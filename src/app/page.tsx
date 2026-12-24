import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { logFailure } from "@/lib/log.ts";
import { landingPath } from "@/lib/nav.ts";
import { getMe } from "@/lib/server-api.ts";

// A session that cannot be checked goes to /settings, where the layout explains why.
export default async function Home() {
  const incoming = await headers();
  let me;
  try {
    me = await getMe(incoming);
  } catch (error) {
    logFailure("GET", "/me", error);
    redirect("/settings");
  }
  redirect(me ? landingPath(me.user) : "/login");
}
