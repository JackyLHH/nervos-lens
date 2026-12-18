import type { Metadata } from "next";
import type { ReactNode } from "react";
import { siteOrigin } from "../lib/site-origins";
import "./globals.css";

const title = "Nervos Lens";
const description = "Read the daily Nervos CKB briefing, explore posts from X, Nervos Talk and Reddit, and catch up on Telegram discussions.";

export const metadata: Metadata = {
  title,
  description,
  robots: { index: false, follow: false },
  icons: { icon: "/favicon.svg" },
  alternates: {
    types: {
      "application/json": [{ url: siteOrigin + "/editions/latest.json", title: "Latest Nervos Daily Briefing" }],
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
            <a href="https://github.com/JackyLHH/nervos-lens">Source code ↗</a>
            <a className="back-to-top" href="#top">Back to top ↑</a>
          </div>
        </footer>
      </body>
    </html>
  );
}
