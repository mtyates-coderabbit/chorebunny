import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import { Providers } from "./providers";
import "./globals.css";

const nunito = Nunito({
  subsets: ["latin"],
  variable: "--font-nunito",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ChoreBunny",
  description: "Morning and evening chore routines for kids.",
  applicationName: "ChoreBunny",
  appleWebApp: {
    capable: true,
    title: "ChoreBunny",
    statusBarStyle: "default",
  },
  icons: {
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#F97316",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={nunito.variable}>
      <body className="font-[family-name:var(--font-nunito)] min-h-screen" style={{ background: "#FFF8F0" }}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
