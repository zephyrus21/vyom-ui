import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Anek_Latin, Figtree } from "next/font/google";
import { ServiceWorkerRegistrar } from "@/components/system/ServiceWorkerRegistrar.tsx";
import { LOOK_SCRIPT } from "@/lib/look-script.ts";
import { ToastHost } from "@/components/system/ToastHost.tsx";

const anek = Anek_Latin({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-anek",
  display: "swap",
});

// Printed papers only (#print-root in globals.css). Not preloaded: PrintBar fetches it where there is something to print.
const figtree = Figtree({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-figtree",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: "Vyom",
  description: "Store management",
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Stops iPhones zooming in on a tapped field. They still allow a pinch; Android does not.
  maximumScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The script adds data-theme before React takes over.
    <html lang="en" suppressHydrationWarning className={`${anek.variable} ${figtree.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: LOOK_SCRIPT }} />
      </head>
      <body>
        {children}
        <ToastHost />
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}
