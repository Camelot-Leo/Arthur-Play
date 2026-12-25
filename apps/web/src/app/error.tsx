"use client";
import { T } from "@arthur/shared";

/** Errore imprevisto del server (es. database non raggiungibile). */
export default function ErrorPage() {
  return (
    <main id="contenuto" className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-6 px-4">
      <h1 className="text-3xl font-semibold">{T.app.serverError}</h1>
      <p>{T.app.serverErrorHint}</p>
      <button type="button" className="btn self-start" onClick={() => location.reload()}>
        {T.app.retry}
      </button>
    </main>
  );
}
