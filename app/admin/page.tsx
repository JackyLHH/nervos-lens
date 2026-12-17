import type { Metadata } from "next";
import Link from "next/link";
import { isAdminAuthenticated, isAdminConfigured } from "../../lib/admin-auth";
import { readAudience } from "../../lib/audience-store";
import { Audience } from "./audience";
import { AdminSignIn, AdminSignOut, TelegramImport } from "./telegram-import";
import "./admin.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin | Nervos Lens",
  description: "Private workspace for Nervos Lens administrators.",
  robots: { index: false, follow: false },
  openGraph: null,
};

export default async function AdminPage({ searchParams }: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const configured = isAdminConfigured();
  const authenticated = configured && await isAdminAuthenticated();
  const analytics = authenticated && (await searchParams).view === "analytics";
  const rows = analytics ? await readAudience() : null;

  return (
    <div className="admin-shell">
      <header className="topbar">
        <div className="topbar-inner admin-topbar">
          <div className="brand"><span className="mark" aria-hidden="true">N</span><span>Nervos Lens</span></div>
          {authenticated && <>
            <nav aria-label="Administration" className="section-navigation admin-nav">
              <Link href="/admin" prefetch={false} className="section-button" aria-current={!analytics ? "page" : undefined}>
                Telegram imports
              </Link>
              <Link href="/admin?view=analytics" prefetch={false} className="section-button" aria-current={analytics ? "page" : undefined}>
                Analytics
              </Link>
            </nav>
            <AdminSignOut />
          </>}
        </div>
      </header>
      <main className={authenticated ? "admin-main" : "admin-main admin-main-signin"}>
        {analytics ? (
          <Audience rows={rows} today={new Date().toISOString().slice(0, 10)} />
        ) : authenticated ? (
          <>
            <div className="admin-heading">
              <h1>Telegram imports</h1>
              <p>Upload and review the import history for individual Telegram chats.</p>
            </div>
            <TelegramImport />
          </>
        ) : configured ? <AdminSignIn /> : (
          <section className="admin-card admin-signin" aria-labelledby="admin-unavailable-title">
            <h1 id="admin-unavailable-title">Admin access is unavailable</h1>
            <p>Contact the site administrator to enable sign-in.</p>
          </section>
        )}
      </main>
    </div>
  );
}
