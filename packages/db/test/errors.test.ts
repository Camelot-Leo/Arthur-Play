import { inspect } from "node:util";
import { afterAll, describe, expect, it } from "vitest";
import { createDb, eq, users } from "../src";

/** Next e altri strumenti stampano da soli gli errori non gestiti: l'errore stesso non deve contenere valori. */
describe("errori del database senza dati (vincolo 5)", () => {
  const down = createDb("postgres://x:x@127.0.0.1:1/x", 1);
  const up = createDb(undefined, 1);
  afterAll(() => Promise.all([down.client.end(), up.client.end()]));
  const failure = (p: PromiseLike<unknown>) => Promise.resolve(p).then(() => expect.fail("doveva fallire"), (e: Error) => e);

  it("database irraggiungibile: nessun parametro, resta il codice", async () => {
    const e = await failure(down.db.select().from(users).where(eq(users.email, "anna@example.it")));
    const out = inspect(e, { depth: 5 }) + e.stack + e.message;
    expect(out).not.toContain("anna");
    expect(out).toContain("ECONNREFUSED");
  });

  it("valore rifiutato da PostgreSQL: il valore non compare", async () => {
    const e = await failure(up.db.select().from(users).where(eq(users.id, "anna-segreta")));
    const out = inspect(e, { depth: 5, showHidden: true }) + e.stack + e.message;
    expect(out).not.toContain("anna");
    expect(out).toContain("22P02");
  });
});
