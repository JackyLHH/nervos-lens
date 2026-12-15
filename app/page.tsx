import { Suspense } from "react";
import Dashboard from "./dashboard";

export default function Page() {
  return (
    <Suspense fallback={<main className="workspace"><h1>Nervos Lens</h1></main>}>
      <Dashboard />
    </Suspense>
  );
}
