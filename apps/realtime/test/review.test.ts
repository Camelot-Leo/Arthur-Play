/** Regressioni trovate nella revisione completa dopo la Fase 6. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, EV, validateAnswer, type ActivityContent } from "@arthur/shared";
import { K, createSession, safeError, sessionKeys, signTicket } from "@arthur/shared/server";
import { ModerationStore } from "../src/moderation";
import { SECRET, emit, newSession, nextEvent, socket, startServer, waitConnect } from "./helpers";

type Srv = Awaited<ReturnType<typeof startServer>>;
let srv: Srv;
beforeAll(async () => {
  srv = await startServer();
  await srv.redis.flushdb();
});
afterAll(() => srv.stop());

const open = async (auth: Record<string, unknown>) => {
  const s = srv.track(socket(srv.url, auth));
  await waitConnect(s);
  return s;
};

const quizActivity: ActivityContent = {
  title: "Quiz",
  settings: { ...DEFAULT_SETTINGS, mission: { enabled: true, type: "correct", target: 50 } },
  slides: [
    {
      id: "z1",
      type: "quiz",
      question: "?",
      mode: "single",
      options: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
      ],
      correctOptionId: "a",
      acceptedAnswers: [],
      timerSeconds: null,
    },
    { id: "fine", type: "content", title: "Fine" },
  ],
};
const quizSession = async () => {
  const s = await createSession(srv.redis, { ownerId: "o", activity: quizActivity });
  return { ...s, control: await signTicket(SECRET, { sid: s.sid, uid: "o", role: "control" }) };
};

describe("revisione", () => {
  it("il conteggio dei connessi ignora i residui di un'istanza realtime terminata", async () => {
    const s = await newSession(srv.redis);
    await srv.redis.hset(`${K.prefix(s.sid)}online`, "istanza-morta", 7);
    const ctrl = await open({ role: "control", ticket: s.control });
    const presence = nextEvent<{ count: number }>(ctrl, EV.presence);
    const p = await open({ role: "participant", code: s.code });
    await emit(p, EV.join, { nickname: "Lince Agile 11" });
    expect((await presence).count).toBe(1);
    expect((await emit(ctrl, EV.init)).participants).toBe(1);
  });

  it("dopo un riavvio del realtime il timer in corso chiude comunque le risposte", async () => {
    const s = await quizSession();
    const now = Date.now();
    await srv.redis.hset(K.meta(s.sid), { timerStart: now, timerEnd: now + 1000 });
    const p = await open({ role: "participant", code: s.code });
    const closed = nextEvent(p, EV.state, (st: any) => st.locked && st.reveal?.correctOptionId === "a", 3000);
    await emit(p, EV.join, { nickname: "Gufo Forte 12" });
    await closed;
  });

  it("passando oltre un quiz con risposte, il quiz si chiude e conta per la missione", async () => {
    const s = await quizSession();
    const ctrl = await open({ role: "control", ticket: s.control });
    const p = await open({ role: "participant", code: s.code });
    await emit(p, EV.join, { nickname: "Orso Felice 13" });
    expect((await emit(p, EV.answer, { slideId: "z1", answer: { optionId: "a" } })).ok).toBe(true);
    const state = nextEvent(p, EV.state, (st: any) => st.index === 1);
    await emit(ctrl, EV.goto, { index: 1 });
    expect((await state).mission).toMatchObject({ value: 100, completed: true });
    expect(await srv.redis.sismember(K.locked(s.sid), "z1")).toBe(1);
  });

  it("i temi già calcolati restano disponibili in Regia quando sono nascosti in Proiezione", async () => {
    const s = await newSession(srv.redis);
    const ctrl = await open({ role: "control", ticket: s.control });
    const screen = await open({ role: "projection", ticket: s.projection });
    await emit(ctrl, EV.goto, { index: 2 });
    await srv.redis.set(K.themes(s.sid, "q2"), JSON.stringify([{ label: "Fiducia", count: 10, examples: [] }]), "PX", 60_000);
    const shown = nextEvent(screen, EV.results, (r) => r.themes?.length === 1);
    await emit(ctrl, EV.themes, { slideId: "q2", visible: true });
    await shown;
    const hidden = nextEvent(screen, EV.results, (r) => !r.themes);
    const inControl = nextEvent(ctrl, EV.results);
    await emit(ctrl, EV.themes, { slideId: "q2", visible: false });
    await hidden;
    expect((await inControl).themes).toHaveLength(1);
  });

  it("una scrittura in ritardo rispetto alla chiusura non lascia dati in Redis", async () => {
    const s = await newSession(srv.redis);
    const ctrl = await open({ role: "control", ticket: s.control });
    await emit(ctrl, EV.close);
    await srv.redis.hset(K.txt(s.sid, "q2"), "1", "in volo");
    await expect.poll(() => sessionKeys(srv.redis, s.sid), { timeout: 5000 }).toEqual([]);
  });

  it("liste di moderazione vuote nel database: il filtro resta attivo", async () => {
    const m = new ModerationStore(async () => []);
    await m.refresh();
    expect(m.isFiltered("c4zz0")).toBe(true);
  });

  it("log degli errori: nessuna riga del messaggio, anche se è su più righe", () => {
    const stack = safeError(new Error("Failed query: insert\nparams: anna@example.it\n    at anna@example.it")).stack;
    expect(stack).toContain("review.test.ts");
    expect(stack).not.toContain("anna");
  });

  it("word cloud: la stessa parola ripetuta da una persona conta una volta", () => {
    const r = validateAnswer({ id: "w", type: "wordcloud", question: "?", maxEntries: 3 }, { words: ["Fiducia", "fiducia ", "ascolto"] });
    expect(r.ok && (r.value as { words: string[] }).words).toHaveLength(2);
  });
});
