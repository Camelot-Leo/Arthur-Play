import type { NextConfig } from "next";
import path from "node:path";

const isDev = process.env.NODE_ENV !== "production";

/** Origine del servizio realtime: vuota in produzione (stesso dominio via reverse proxy). */
const realtime = process.env.NEXT_PUBLIC_REALTIME_URL ?? "";
const realtimeWs = realtime.replace(/^http/, "ws");

/**
 * Content Security Policy: nessun dominio terzo. Script, stili, font, immagini e
 * connessioni solo dal dominio dell'app (e dal servizio realtime, stesso host).
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${realtime ? ` ${realtime} ${realtimeWs}` : ""}`,
  "media-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const config: NextConfig = {
  poweredByHeader: false,
  // Il server di sviluppo non deve scrivere file nel repository (AGENTS.md/CLAUDE.md generati da Next).
  agentRules: false,
  // Solo sviluppo: host della rete locale ammessi (es. prova da smartphone sul Wi-Fi). In produzione non serve.
  allowedDevOrigins: (process.env.DEV_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean),
  reactStrictMode: true,
  transpilePackages: ["@arthur/shared", "@arthur/db", "@arthur/ai"],
  serverExternalPackages: ["ioredis", "postgres", "pino", "sharp", "nodemailer"],
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
        ],
      },
      // Un mese di cache: se un font cambia, va cambiato anche il nome del file.
      { source: "/fonts/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=2592000" }] },
    ];
  },
};

export default config;
