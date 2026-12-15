import type { Metadata } from "next";
import { isAdminAuthenticated, isAdminConfigured } from "../../lib/admin-auth";
import { AdminSignIn, AdminSignOut, TelegramImport } from "./telegram-import";
import "./admin.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Telegram imports | Nervos Lens",
  description: "Private workspace for importing Telegram chat exports.",
  robots: { index: false, follow: false },
  openGraph: null,
};

export default async function AdminPage() {
  const configured = isAdminConfigured();
  const authenticated = configured && await isAdminAuthenticated();

  return (
    <div className="admin-shell">
      <header className="topbar">
        <div className="topbar-inner admin-topbar">
          <div className="brand"><span className="mark" aria-hidden="true">N</span><span>Nervos Lens</span></div>
          {authenticated && <AdminSignOut />}
        </div>
      </header>
      <main className={authenticated ? "admin-main" : "admin-main admin-main-signin"}>
        {authenticated ? (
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
