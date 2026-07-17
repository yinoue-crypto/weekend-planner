import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_JP, Shippori_Mincho } from "next/font/google";
import "./globals.css";
import FamilySyncProvider from "@/components/FamilySyncProvider";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";

const sans = IBM_Plex_Sans_JP({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const display = Shippori_Mincho({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-display",
  display: "swap",
});

export const metadata: Metadata = {
  title: "週末ナビ｜家族でどこ行く？",
  description:
    "気分・天気・家族構成から半日〜終日のプランを自動生成。東海・関西対応。閲覧専用リンクで家族に共有できます。",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "週末ナビ",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: "#1b6b62",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja" className={`h-full ${sans.variable} ${display.variable}`}>
      <body className={`${sans.className} min-h-full antialiased`}>
        <div className="app-shell mx-auto max-w-md min-h-screen flex flex-col">
          <FamilySyncProvider>{children}</FamilySyncProvider>
        </div>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
