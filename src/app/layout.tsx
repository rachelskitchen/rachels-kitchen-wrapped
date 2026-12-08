import type { Metadata, Viewport } from "next";
import { Rubik, Luckiest_Guy, Yellowtail } from "next/font/google";
import "./globals.css";

const rubik = Rubik({
  variable: "--font-rubik",
  subsets: ["latin"],
});

// The chunky display font and script wordmark from the "12 Days of
// Rachel's" holiday campaign (Rachel's Wrapped is Day 6 of it) — used to
// tie the Wrapped page into that campaign's look rather than feeling like
// an unrelated page.
const luckiestGuy = Luckiest_Guy({
  variable: "--font-display",
  weight: "400",
  subsets: ["latin"],
});

const yellowtail = Yellowtail({
  variable: "--font-script",
  weight: "400",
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
      className={`${rubik.variable} ${luckiestGuy.variable} ${yellowtail.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background">{children}</body>
    </html>
  );
}
