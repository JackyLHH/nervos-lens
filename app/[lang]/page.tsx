import { Suspense } from "react";
import { notFound } from "next/navigation";
import Dashboard from "../dashboard";
import { choose, isLocale } from "../../lib/locale";

export default async function Page({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  return (
    <Suspense fallback={<main className="workspace"><h1>{choose(lang, "Nervos 观察", "Nervos Lens")}</h1></main>}>
      <Dashboard locale={lang} />
    </Suspense>
  );
}
