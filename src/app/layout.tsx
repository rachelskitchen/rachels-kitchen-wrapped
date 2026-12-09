import type { Metadata, Viewport } from "next";
import { Grandstander, Nunito } from "next/font/google";
import "./globals.css";

// The actual "12 Days of Rachel's" holiday campaign fonts (Rachel's Wrapped
// is Day 6 of it) — Grandstander for display headlines, Nunito for
// everything else, both always italic in the campaign's own materials.
const grandstander = Grandstander({
  variable: "--font-display",
  weight: ["800", "900"],
  style: "italic",
  subsets: ["latin"],
});

const nunito = Nunito({
  variable: "--font-nunito",
  weight: "900",
  style: "italic",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Rachel's Kitchen Wrapped",
  description: "Your year of Rachel's Kitchen, wrapped up.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${grandstander.variable} ${nunito.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background">{children}</body>
    </html>
  );
}
