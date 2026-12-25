import { Store } from "lucide-react";

// The shop's logo, or a neutral store icon when it has none.
export function ShopMark({ logoUrl, size }: { logoUrl: string | null; size: "sm" | "lg" }) {
  const box = size === "lg" ? "h-[72px] w-[72px] rounded-[22px]" : "h-[42px] w-[42px] rounded-[13px]";
  if (logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt="" className={`${box} shrink-0 object-cover`} />;
  }
  return (
    <div aria-hidden className={`${box} flex shrink-0 items-center justify-center bg-primary text-on-primary ring-1 ring-inset ring-ink/10`}>
      <Store size={size === "lg" ? 34 : 22} strokeWidth={1.8} />
    </div>
  );
}
