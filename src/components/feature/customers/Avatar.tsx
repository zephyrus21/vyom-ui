import { UserRound } from "lucide-react";
import { initials } from "@/lib/initials.ts";

/** A customer's letters in a colour that stays theirs. The name is beside it, so it is not read out. */
export function Avatar({ id, name, className = "size-[46px]" }: { id: string; name: string; className?: string }) {
  const tone = parseInt(id.slice(0, 6), 16) % 5;
  return (
    <span aria-hidden className={`tone-${Number.isNaN(tone) ? "none" : tone} grid shrink-0 place-items-center rounded-full font-bold ${className}`}>
      {name.trim() === "" ? <UserRound size={20} /> : initials(name)}
    </span>
  );
}
