import type { Metadata } from "next";
import { Inter } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

const gtaArtDecoCondensed = localFont({
  src: [
    {
      path: "../public/fonts/GTAArtDeco_CondensedBold.woff",
      weight: "700",
      style: "normal",
    },
    {
      path: "../public/fonts/GTAArtDeco_CondensedHeavy.woff",
      weight: "900",
      style: "normal",
    },
  ],
  variable: "--font-deco-local",
  display: "swap",
});

export const metadata: Metadata = {
  title: "LEONIDA ARCHIVES — Grand Theft Auto VI Photography",
  description:
    "Captured moments across Vice City, Grassrivers and the keys of Leonida.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-theme="dark"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
      className={`${inter.variable} ${gtaArtDecoCondensed.variable} h-full antialiased`}
    >
      <body className="relative min-h-full flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]">
        <div className="relative z-10 flex-1 w-full">{children}</div>
      </body>
    </html>
  );
}
