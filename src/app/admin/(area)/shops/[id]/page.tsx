import { ShopActions } from "@/components/feature/admin/ShopActions.tsx";

export default async function AdminShopPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ShopActions id={id} />;
}
