"use client";
import { io, type Socket } from "socket.io-client";
import { REALTIME_PATH } from "@arthur/shared";

/** URL del servizio realtime: vuoto = stesso dominio (produzione dietro reverse proxy). */
const REALTIME_URL = process.env.NEXT_PUBLIC_REALTIME_URL || undefined;

type Auth = Record<string, unknown> | ((cb: (data: object) => void) => void);

export function connectRealtime(auth: Auth): Socket {
  return io(REALTIME_URL as string, {
    path: REALTIME_PATH,
    auth: auth as never,
    transports: ["websocket", "polling"],
    // Reti scolastiche che bloccano i WebSocket: si passa al polling HTTP.
    tryAllTransports: true,
    reconnection: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
    timeout: 10_000,
  });
}

/** Ticket di 5 minuti per Regia/Proiezione, richiesto a ogni (ri)connessione. */
export function ticketAuth(sid: string, role: "control" | "projection") {
  const request = (cb: (data: object) => void) => {
    fetch(`/api/sessioni/${encodeURIComponent(sid)}/ticket?ruolo=${role === "projection" ? "proiezione" : "regia"}`, { cache: "no-store" })
      .then((r) => {
        if (r.status >= 500) throw new Error("web");
        return r.json();
      })
      .then((d: { ticket?: string }) => cb({ role, ticket: d.ticket ?? "" }))
      // Sito momentaneamente irraggiungibile: si riprova, la sessione non è finita.
      .catch(() => setTimeout(() => request(cb), 2000));
  };
  return request;
}

/**
 * Dopo un rifiuto del server in fase di connessione (es. troppe richieste) Socket.IO non
 * riprova da solo: si ritenta dopo qualche secondo, finché la pagina è aperta.
 */
export function retryRejected(socket: Socket) {
  if (!socket.active) setTimeout(() => socket.listeners("connect").length && socket.connect(), 3000);
}

export function emitAck<T>(socket: Socket, event: string, payload?: unknown): Promise<T> {
  return socket.timeout(8000).emitWithAck(event, payload) as Promise<T>;
}
