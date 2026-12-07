import { Suspense } from "react";
import { App } from "../components/App";

export default function Page() {
  return (
    <Suspense fallback={<main className="page">Reading the ice…</main>}>
      <App />
    </Suspense>
  );
}
