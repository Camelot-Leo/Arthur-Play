/** Regressioni trovate nella revisione completa dopo la Fase 6. */
import { devices, expect, test, type Browser } from "@playwright/test";
import { readFileSync } from "node:fs";
import { DEFAULT_SETTINGS, parseImport, type ActivityContent } from "@arthur/shared";
import { createRedis } from "@arthur/shared/server";
import { createActivity, createFacilitator, loginCookie, sampleActivity } from "./helpers";

async function open(browser: Browser, userId?: string) {
  const c = await browser.newContext(userId ? {} : { ...devices["Pixel 7"] });
  if (userId) await c.addCookies([await loginCookie(userId)]);
  return c.newPage();
}

async function startLive(browser: Browser, content: ActivityContent) {
  const user = await createFacilitator();
  await createActivity(user.id, content);
  const fac = await open(browser, user.id);
  await fac.goto("/attivita");
  await fac.getByRole("button", { name: "Avvia sessione live" }).click();
  await fac.waitForURL(/\/regia\//);
  await expect(fac.locator("header strong.font-mono")).toHaveText(/\d{3} \d{3}/);
  const code = (await fac.locator("header strong.font-mono").textContent())!.replace(/\s/g, "");
  return { user, fac, code, sid: fac.url().split("/regia/")[1]! };
}

async function joinPhone(browser: Browser, code: string, nick: string) {
  const phone = await open(browser);
  await phone.goto(`/g/${code}`);
  await phone.getByLabel("Nickname").fill(nick);
  await phone.getByRole("button", { name: "Partecipa" }).click();
  await expect(phone.getByText(`Sei ${nick}`)).toBeVisible();
  return phone;
}

test("rifiuti temporanei: il telefono e la Regia si ricollegano da soli e non perdono la partecipazione", async ({ browser }) => {
  const { fac, code } = await startLive(browser, sampleActivity);
  const phone = await joinPhone(browser, code, "Riccio Calmo 31");

  // Troppe connessioni dallo stesso IP (es. tutta la scuola): il server rifiuta per un po'.
  const redis = createRedis();
  const w = Math.floor(Date.now() / 60_000);
  const buckets = new Set((await redis.keys("ap:rl:*")).map((k) => k.slice(0, k.lastIndexOf(":"))));
  const blocked = [...buckets].flatMap((b) => [`${b}:${w}`, `${b}:${w + 1}`]);
  for (const k of blocked) await redis.set(k, 1_000_000, "EX", 90);
  await phone.reload();
  await expect(phone.getByText(/Riconnessione in corso/)).toBeVisible();
  await redis.del(...blocked);
  await redis.quit();
  await expect(phone.getByText("Sei Riccio Calmo 31")).toBeVisible({ timeout: 15_000 });

  // Il sito non risponde per qualche secondo: la Regia non dichiara chiusa la sessione.
  await fac.route("**/ticket?**", (r) => r.abort());
  await fac.reload();
  await fac.waitForTimeout(1000);
  await expect(fac.getByText("Sessione chiusa")).toHaveCount(0);
  await fac.unroute("**/ticket?**");
  await expect(fac.getByRole("button", { name: "Successiva →" })).toBeEnabled({ timeout: 10_000 });
});

test("missione compiuta: il messaggio sparisce anche se continuano ad arrivare risposte", async ({ browser }) => {
  const { user, fac, code, sid } = await startLive(browser, {
    title: "Missione",
    settings: { ...DEFAULT_SETTINGS, mission: { enabled: true, type: "answers", target: 1 } },
    slides: [{ id: "o1", type: "open", question: "Un'idea?", maxAnswers: 3 }],
  });
  const proj = await open(browser, user.id);
  await proj.goto(`/proiezione/${sid}`);
  const phone = await joinPhone(browser, code, "Tasso Allegro 32");
  const send = async (t: string) => {
    await phone.getByLabel("La tua risposta").fill(t);
    await phone.getByRole("button", { name: "Invia" }).click();
    await expect(proj.getByText(t)).toBeVisible();
  };
  await send("prima idea");
  const banner = proj.getByRole("status").getByText("Missione compiuta!");
  await expect(banner).toBeVisible();
  await send("seconda idea");
  await expect(banner).toHaveCount(0, { timeout: 6000 });
});

test("editor: indica la slide da completare e avvisa delle modifiche non salvate", async ({ browser }) => {
  const user = await createFacilitator();
  const id = await createActivity(user.id, sampleActivity);
  const page = await open(browser, user.id);
  await page.goto(`/attivita/${id}`);
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByText("Salvato", { exact: true })).toBeVisible();
  await page.getByLabel("Titolo dell'attività").fill("Nuovo titolo");
  await expect(page.getByText("Salvato", { exact: true })).toHaveCount(0);

  page.once("dialog", (d) => d.dismiss());
  await page.getByRole("link", { name: "Indietro" }).click();
  await expect(page).toHaveURL(new RegExp(id));

  await page.getByRole("button", { name: "Aggiungi slide" }).click(); // scelta multipla vuota, in fondo
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByText("Non salvato: completa la slide 6.")).toBeVisible();
});

test("Proiezione: con il massimo di opzioni e testi lunghi nulla finisce fuori schermo", async ({ browser }) => {
  const options = Array.from({ length: 8 }, (_, i) => ({ id: `o${i}`, label: `Opzione numero ${i + 1}` }));
  const long = `${"Un testo piuttosto lungo per riempire lo schermo della sala. ".repeat(24)}FINE`;
  const { user, fac, code, sid } = await startLive(browser, {
    title: "Tanto contenuto",
    settings: { ...DEFAULT_SETTINGS, mission: { enabled: true, type: "answers", target: 50 } },
    slides: [
      { id: "t", type: "content", title: "Testo lungo", body: long },
      { id: "c", type: "choice", question: "Quale scegli?", multiple: false, options },
      { id: "p", type: "points", question: "Quanti punti?", options },
      { id: "r", type: "ranking", question: "In che ordine?", options },
    ],
  });
  const proj = await open(browser, user.id);
  await proj.goto(`/proiezione/${sid}`);
  const phone = await joinPhone(browser, code, "Gufo Attento 33");
  const inside = async (text: string | RegExp) => {
    const el = proj.getByRole("main").getByText(text).last();
    await expect(el).toBeVisible();
    await proj.waitForTimeout(500); // fine dell'animazione d'ingresso
    const [a, m] = [(await el.boundingBox())!, (await proj.getByRole("main").boundingBox())!];
    expect(a.y).toBeGreaterThanOrEqual(m.y);
    expect(a.y + a.height).toBeLessThanOrEqual(m.y + m.height);
  };
  await inside(/FINE$/);
  const next = fac.getByRole("button", { name: "Successiva →" });
  await next.click();
  await phone.getByText("Opzione numero 1").click();
  await phone.getByRole("button", { name: "Invia" }).click();
  await inside("1 risposta");
  await inside("Opzione numero 8");
  await next.click();
  await phone.getByRole("spinbutton").first().fill("100");
  await phone.getByRole("button", { name: "Invia" }).click();
  await inside("1 risposta");
  await next.click();
  await phone.getByRole("button", { name: "Invia" }).click();
  await inside("1 risposta");
});

test("telefono: nessuna pagina del facilitatore è più larga dello schermo", async ({ browser }) => {
  const user = await createFacilitator("admin");
  const demo = parseImport(JSON.parse(readFileSync("docs/esempi/attivita-demo.json", "utf8")))!;
  const id = await createActivity(user.id, demo.content);
  const page = await open(browser, user.id);
  await page.setViewportSize({ width: 320, height: 568 });
  for (const path of ["/attivita", `/attivita/${id}`, "/admin"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(320);
  }
  // La tabella larga si scorre anche da tastiera
  await page.getByRole("region", { name: "Facilitatori" }).last().focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => page.getByRole("region", { name: "Facilitatori" }).last().evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
});

test("editor: ciò che si scrive durante il caricamento di un'immagine non va perso", async ({ browser }) => {
  const user = await createFacilitator();
  const id = await createActivity(user.id, sampleActivity);
  const page = await open(browser, user.id);
  await page.goto(`/attivita/${id}`);
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  await page.route("**/api/immagini", async (r) => {
    await gate;
    await r.continue();
  });
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await page.getByLabel("Immagine", { exact: true }).first().setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png });
  await page.getByLabel("Titolo", { exact: true }).first().fill("Scritto intanto");
  release();
  await expect(page.getByLabel(/Testo alternativo/)).toBeVisible();
  await expect(page.getByLabel("Titolo", { exact: true }).first()).toHaveValue("Scritto intanto");
});

test("ritmo libero: la propria domanda del Q&A compare subito nell'elenco e si può votare", async ({ browser }) => {
  const user = await createFacilitator();
  const activityId = await createActivity(user.id, { title: "Q&A", settings: DEFAULT_SETTINGS, slides: [{ id: "d", type: "qa", question: "Domande?" }] });
  const fac = await open(browser, user.id);
  const res = await fac.request.post("/api/sessioni", { headers: { origin: "http://localhost:3000" }, data: { activityId, mode: "async", expiresAt: Date.now() + 3_600_000 } });
  expect(res.ok(), await res.text()).toBe(true);
  const phone = await open(browser);
  await phone.goto(`/g/${(await res.json()).code}`);
  await phone.getByRole("button", { name: "Inizia" }).click();
  await phone.getByLabel("Fai una domanda").fill("Come si comincia?");
  await phone.getByRole("button", { name: "Invia domanda" }).click();
  await phone.getByRole("button", { name: "Vota: Come si comincia?" }).click();
  await expect(phone.getByRole("button", { name: "Hai votato: Come si comincia?" })).toContainText("1");
});

test("inviti: oltre il limite si riceve un avviso; font con cache; icona presente", async ({ browser }) => {
  const admin = await createFacilitator("admin");
  const page = await open(browser, admin.id);
  const headers = { origin: "http://localhost:3000" };
  // Dati non validi: contano per il limite, ma non creano account né email.
  for (let i = 0; i < 30; i++) expect((await page.request.post("/api/admin/inviti", { headers, data: {} })).status()).toBe(400);
  expect((await page.request.post("/api/admin/inviti", { headers, data: {} })).status()).toBe(429);
  expect((await page.request.get("/fonts/Satoshi-Variable.woff2")).headers()["cache-control"]).toContain("max-age=2592000");
  await page.goto("/");
  const icon = await page.locator('link[rel="icon"]').getAttribute("href");
  expect((await page.request.get(icon!)).ok()).toBe(true);
});
