import { Settings } from "@/components/feature/settings/Settings.tsx";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  return <Settings tab={(await searchParams).tab} />;
}
