import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import Script from "next/script";
import { Providers } from "@/components/Providers";
import { SCRIPT_DO_TEMA } from "@/components/Tema";
import { ServiceWorker } from "@/components/ServiceWorker";
import { ProgressierUtilizador } from "@/components/ProgressierUtilizador";
import { PROGRESSIER } from "@/lib/config";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"], weight: ["600", "700", "800"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "BOSS Restaurante", template: "%s · BOSS Restaurante" },
  description: "Gestão de sala, pedidos, cozinha e conta, ligada à facturação do BOSS.",
  robots: { index: false, follow: false },
  applicationName: "BOSS Restaurante",
  // Só pode haver um manifesto: o nosso, ou o do Progressier quando estiver ligado.
  manifest: PROGRESSIER?.manifesto ?? "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "BOSS Rest.", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f3ef" },
    { media: "(prefers-color-scheme: dark)", color: "#1c1917" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-AO" className={`${inter.variable} ${jakarta.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_DO_TEMA }} />
      </head>
      <body className="flex min-h-full flex-col">
        <Providers>
          {children}
          <ProgressierUtilizador />
        </Providers>
        <ServiceWorker />
        {PROGRESSIER && <Script src={PROGRESSIER.script} strategy="afterInteractive" />}
      </body>
    </html>
  );
}
