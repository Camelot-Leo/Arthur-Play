import { DrizzleQueryError } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export * from "./schema";
export { and, arrayContains, asc, desc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
export { schema };

/**
 * Vincolo 5: gli errori di Drizzle riportano i valori della query (email, hash di sessione) e Next
 * li stampa da solo nei log. Qui si tolgono all'origine: restano la query con i segnaposto e il codice.
 */
Object.defineProperties(DrizzleQueryError.prototype, {
  params: {
    set(this: Error) {
      this.message = "Failed query";
    },
  },
  // Al posto dell'errore di PostgreSQL (il cui messaggio può citare i valori) resta solo il suo codice.
  cause: {
    set(this: Error & { code?: string }, cause: { code?: string } | undefined) {
      this.code = cause?.code;
    },
  },
});

export const databaseUrl = () => process.env.DATABASE_URL ?? "postgres://arthur:arthur@127.0.0.1:5432/arthur_play";

export function createDb(url = databaseUrl(), max = 10) {
  const client = postgres(url, { max, onnotice: () => {} });
  return { db: drizzle(client, { schema }), client };
}

export type Db = ReturnType<typeof createDb>["db"];
