import type { Metadata } from "next";
import { DM_Sans } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

// One family, for headings and text (DESIGN.md, "Type").
const body = DM_Sans({ variable: "--font-body", subsets: ["latin"] });

export const metadata: Metadata = { title: "Deal desk", robots: { index: false, follow: false } };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={body.variable}>
      <body>{children}</body>
    </html>
  );
}
