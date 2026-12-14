import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { choose, isLocale, languageTag, locales } from "../../lib/locale";
import "../globals.css";

type Params = { params: Promise<{ lang: string }> };

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) return {};

  const title = choose(lang, "Nervos 观察", "Nervos Lens");
  const description = choose(
    lang,
    "浏览 Nervos 和 CKB 生态的社区讨论、动态简报和原始出处。",
    "Follow Nervos and CKB ecosystem discussions, briefings, and original sources.",
  );
  return {
    title,
    description,
    robots: { index: false, follow: false },
    icons: { icon: "/favicon.svg" },
    openGraph: { title, description, locale: lang === "zh" ? "zh_CN" : "en_US", type: "website" },
  };
}

export default async function LanguageLayout({ children, params }: Readonly<Params & { children: React.ReactNode }>) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  return (
    <html lang={languageTag[lang]}>
      <body>
        {children}
        <footer className="site-footer">
          <div className="workspace">
            <a href="https://github.com/JackyLHH/nervos-lens">{choose(lang, "开源代码", "Source code")}</a>
          </div>
        </footer>
      </body>
    </html>
  );
}
