import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { siteOrigin } from "../lib/site-origins";
import "./globals.css";

const title = "Nervos Lens";
const description = "Read Nervos Today and Nervos Weekly, follow CKB discussions across four platforms and explore 60 days of community activity, sentiment and project updates.";

export const metadata: Metadata = {
  description,
  robots: { index: false, follow: false },
  icons: { icon: "/favicon.svg" },
  alternates: {
    types: {
      "application/json": [
        { url: siteOrigin + "/editions/latest.json", title: "Latest edition of Nervos Today" },
        { url: siteOrigin + "/weekly/briefings.json", title: "Nervos Weekly archive" },
      ],
    },
  },
  openGraph: { title, description, locale: "en_US", type: "website" },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        {children}
        <footer className="site-footer">
          <div className="workspace">
            <a href="https://github.com/JackyLHH/nervos-lens">GitHub ↗</a>
            <Link href="/?view=methodology" prefetch={false}>How we report</Link>
            <a className="back-to-top" href="#top">Back to top ↑</a>
          </div>
        </footer>
      </body>
    </html>
  );
}
