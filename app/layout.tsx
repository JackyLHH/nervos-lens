import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "今日 Nervos · Nervos 舆情监测",
  description: "跟踪 Nervos 与 CKB 生态的重点进展、平台讨论和往期日报，沿时间线查看原始出处。",
  openGraph: {
    title: "今日 Nervos",
    description: "浏览 Nervos 与 CKB 生态动态、原帖和往期日报。",
    locale: "zh_CN",
    type: "website",
  },
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
