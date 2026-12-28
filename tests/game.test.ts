import { test, expect } from "vitest";
import { fresh, view, change, restore, type Game } from "../server/game.ts";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { io } from "socket.io-client";
function start() {
  const g = fresh();
  for (const name of ["А", "Б", "В"]) {
    change(g, { type: "join", name }, name, false, []);
    change(g, { type: "ready" }, name, false, []);
  }
  change(g, { type: "start", round: g.round }, "", true, ["1", "2"]);
  return g;
}
const reveal = (g: Game) =>
  change(g, { type: "reveal", round: g.round }, "", true, []);
test("голоса и сессии скрыты, повтор не меняет счёт", () => {
  const g = start();
  const a = { type: "vote" as const, id: g.players[0].id, round: g.round };
  change(g, a, "А", false, []);
  expect(() =>
    change(g, { ...a, id: g.players[1].id }, "А", false, []),
  ).toThrow();
  expect(() =>
    change(g, { type: "reveal", round: g.round }, "", false, []),
  ).toThrow();
  for (const admin of [false, true]) {
    const data = view(g, "", admin, new Set());
    expect(data).not.toHaveProperty("votes");
    expect(data.results).toEqual([]);
    expect(data.players[0]).not.toHaveProperty("session");
  }
  reveal(g);
  expect(() => reveal(g)).toThrow();
  expect(g.players.map((p) => p.score)).toEqual([1, 0, 0]);
  change(g, { type: "next", round: g.round }, "", true, []);
  expect(() => change(g, a, "Б", false, [])).toThrow();
  reveal(g);
  expect(g.players.map((p) => p.score)).toEqual([1, 0, 0]);
});
test("ничья и пропуск", () => {
  const g = start();
  for (const p of g.players.slice(0, 2))
    change(g, { type: "vote", id: p.id, round: g.round }, p.name, false, []);
  reveal(g);
  expect(g.players.map((p) => p.score)).toEqual([1, 1, 0]);
});
test("SQLite переживает перезапуски во всех играх и восстановление из копии", async () => {
  const dir = mkdtempSync(join(tmpdir(), "winter-"));
  let dbFile = join(dir, "test.sqlite");
  let child: ChildProcess;
  const s = io("http://127.0.0.1:3918", {
    auth: { sid: "a".repeat(48), password: "test" },
    autoConnect: false,
  });
  async function boot() {
    child = spawn(process.execPath, ["server/index.ts"], {
      env: {
        ...process.env,
        PORT: "3918",
        HOST: "127.0.0.1",
        DB_FILE: dbFile,
        ADMIN_PASSWORD: "test",
      },
    });
    await once(child.stdout!, "data");
    s.connect();
    return new Promise<import("../server/game.ts").State>((resolve) =>
      s.once("state", resolve),
    );
  }
  async function stop() {
    s.disconnect();
    if (child?.exitCode === null) {
      child.kill();
      await once(child, "exit");
    }
  }
  async function act(type: string, data = {}) {
    s.emit("action", { type, ...data });
    return new Promise<import("../server/game.ts").State>((resolve) =>
      s.once("state", resolve),
    );
  }
  try {
    const first = await boot();
    const { me } = await act("join", { name: "Ира" });
    await act("ready");
    const { round } = await act("start", { round: first.round });
    await act("vote", { round, id: me });
    await stop();
    expect(await boot()).toMatchObject({ me, voted: true, count: 1 });
    await act("reveal", { round });
    await stop();
    expect(await boot()).toMatchObject({
      me,
      phase: "REVEAL",
      players: [{ score: 1 }],
    });
    const done = await act("finish", { round });
    const pause = await act("break", { round: done.round });
    const second = await act("start", { game: "bans", round: pause.round });
    await act("vote", { id: "proposed", round: second.round });
    await stop();
    const restarted = await boot();
    expect(restarted).toMatchObject({
      me,
      game: "bans",
      question: second.question,
      round: second.round,
      voted: true,
      board: [{ majority: 1, bans: 0, total: 1 }],
    });
    expect(restarted).not.toHaveProperty("correctAnswer");
    const answer = await act("reveal", { round: second.round });
    expect(answer.explanation).toBeTruthy();
    await stop();
    expect(await boot()).toMatchObject({
      phase: "REVEAL",
      board: answer.board,
      correctAnswer: answer.correctAnswer,
    });
    const done2 = await act("finish", { round: second.round });
    const pause2 = await act("break", { round: done2.round });
    const third = await act("start", {
      game: "price-compare",
      round: pause2.round,
    });
    await act("vote", { round: third.round, id: "a" });
    await stop();
    const saved = await boot();
    expect(saved).toMatchObject({
      me,
      round: third.round,
      options: third.options,
      voted: true,
      board: answer.board,
    });
    expect(saved).not.toHaveProperty("prices");
    const result = await act("reveal", { round: third.round });
    expect(result.difference).toBe(1099000);
    expect(result.board[0].total).toBe(answer.board[0].total + 1);
    dbFile = execFileSync(process.execPath, ["server/backup.ts", dir], {
      env: { ...process.env, DB_FILE: dbFile },
      encoding: "utf8",
    }).trim();
    await stop();
    expect(await boot()).toMatchObject({
      board: result.board,
      prices: result.prices,
    });
  } finally {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  }
}, 15000);
test.each([1, 2, 12, 50, 125])("готовы и голосуют %i игроков", (n) => {
  const g = fresh();
  for (let i = 0; i < n; i++) {
    const name = "Гость" + i;
    change(g, { type: "join", name }, name, false, []);
    change(g, { type: "ready" }, name, false, []);
  }
  change(g, { type: "start", round: g.round }, "", true, ["Вопрос"]);
  for (const p of g.players)
    change(
      g,
      { type: "vote", round: g.round, id: g.players[0].id },
      p.session,
      false,
      [],
    );
  reveal(g);
  expect(view(g, "", false, new Set()).results[0].voters).toHaveLength(n);
  expect(g.players.every((p) => p.score === 1)).toBe(true);
});
test("переходы, опоздавшие, тайна ответов, повтор и сквозной счёт", () => {
  const g = start();
  const admin = (
    type: "finish" | "break" | "next" | "end" | "start",
    game?: "bans" | "majority",
  ) => change(g, { type, game, round: g.round }, "", true, ["1"]);
  const vote = (session: string, id: string) =>
    change(g, { type: "vote", round: g.round, id }, session, false, []);
  vote("А", g.players[0].id);
  reveal(g);
  admin("finish");
  expect(g.phase).toBe("GAME_RESULTS");
  admin("break");
  change(g, { type: "join", name: "Г" }, "Г", false, []);
  change(g, { type: "ready" }, "Г", false, []);
  admin("start", "bans");
  expect(() =>
    change(g, { type: "join", name: "Д" }, "Д", false, []),
  ).toThrow();
  const card = g.cards[0];
  expect(() => vote("А", g.players[0].id)).toThrow();
  vote("А", card.correctAnswer);
  vote("Г", card.correctAnswer);
  expect(() => vote("Г", "fiction")).toThrow();
  for (const admin of [true, false]) {
    const v = view(g, "А", admin, new Set());
    for (const key of [
      "votes",
      "cards",
      "correctAnswer",
      "source",
      "explanation",
      "questions",
    ])
      expect(v).not.toHaveProperty(key);
    expect(v.results).toEqual([]);
    expect(v.options).toHaveLength(3);
  }
  reveal(g);
  expect(() => reveal(g)).toThrow();
  const state = () => view(g, "Г", false, new Set());
  expect(state().explanation).toBe(card.explanation);
  expect(state().board[0]).toMatchObject({ name: "А", total: 2 });
  expect(state().board[1]).toMatchObject({ name: "Г", majority: 0, total: 1 });
  admin("finish");
  admin("break");
  admin("start", "majority");
  expect(state().board.map((x) => x.total)).toEqual([1, 1, 0, 0]);
  expect(g.completed.majority).toBeUndefined();
  expect(g.completed.bans?.scores).toHaveLength(4);
  reveal(g);
  admin("finish");
  admin("end");
  expect(state().program).toBe("FINISHED");
});

test("партия старой версии восстанавливается с голосами и счётом", () => {
  const g = start();
  const first = g.players[0];
  first.score = 3;
  change(
    g,
    { type: "vote", id: first.id, round: g.round },
    first.session,
    false,
    [],
  );
  const { completed, cards, game, ...legacy } = g;
  const migrated = restore(legacy as Game);
  expect(view(migrated, first.session, false, new Set())).toMatchObject({
    game: "majority",
    phase: "VOTING",
    voted: true,
  });
  reveal(migrated);
  expect(migrated.players[0].score).toBe(4);
});

test("цены остаются на сервере, голос один, арифметика и порядок сохраняются", () => {
  const g = fresh();
  const command = (type: "start" | "next" | "reveal" | "finish" | "break") =>
    change(g, { type, game: "price-compare", round: g.round }, "", true, []);
  for (const name of ["Ира", "Дима", "Маша"]) {
    change(g, { type: "join", name }, name, false, []);
    change(g, { type: "ready" }, name, false, []);
  }
  const config = {
    type: "configure" as const,
    round: g.round,
    key: "donation" as const,
    price: 150,
  };
  expect(() => change(g, config, "", true, [])).toThrow();
  expect(() => change(g, { ...config, price: 200 }, "", false, [])).toThrow();
  command("start");
  expect(g.pairs).toHaveLength(8);
  expect(compare.deck({ rent: null, donation: null })).toHaveLength(6);
  expect(g.pairs.at(-2)?.options[1].price).toBe(0);
  for (let i = 0; i < g.pairs.length; i++) {
    const [a, b] = g.pairs[i].options;
    const vote = (session: string, id: string) =>
      change(g, { type: "vote", round: g.round, id }, session, false, []);
    vote("Ира", a.id);
    vote("Дима", b.id);
    expect(() => vote("Маша", "fiction")).toThrow();
    expect(() => vote("Ира", b.id)).toThrow();
    for (const admin of [true, false]) {
      const v = view(g, "Ира", admin, new Set());
      expect(v.results).toHaveLength(0);
      expect(v.options.map((p) => p.name)).toEqual([a.title, b.title]);
      expect(JSON.stringify(v)).not.toMatch(
        /"(rentBase|rentSteps|price|prices|difference|correctAnswer|source|pairs|personal|cards|input)":/,
      );
    }
    command("reveal");
    const state = view(g, "Ира", false, new Set());
    if (i === 0)
      expect(state).toMatchObject({
        rentBase: 45000,
        prices: { a: 1155000, b: 56000 },
        difference: 1099000,
      });
    if (i === 7)
      expect(state).toMatchObject({
        prices: { a: 1200, b: 1900 },
        difference: 700,
      });
    expect(state.difference).toBe(Math.abs(a.price - b.price));
    expect(state.prices).toEqual({ a: a.price, b: b.price });
    expect(state.results.find((r) => r.win)?.voters).toEqual([
      g.players[a.price > b.price ? 0 : 1].id,
    ]);
    expect(() => command("reveal")).toThrow();
    if (i + 1 < g.pairs.length) command("next");
  }
  expect(g.players.reduce((sum, p) => sum + p.score, 0)).toBe(g.pairs.length);
  command("finish");
  command("break");
  command("start");
  expect(g.players.every((p) => p.score === 0)).toBe(true);
});

import { demoLobby } from "../server/game.ts";
import { bans, banSchema } from "../server/bans.ts";
import { pair, compare } from "../server/price-compare.ts";

test("перенос после отключения сохраняет голос, прежняя сессия теряет доступ", () => {
  const g = start();
  const id = g.players[0].id;
  const move = (sid: string, online: string[]) =>
    change(g, { type: "join", name: "а" }, sid, false, [], new Set(online));
  expect(() => move("new", ["А"])).toThrow(/занято/);
  change(g, { type: "vote", id, round: g.round }, "А", false, []);
  move("new", []);
  expect(() => move("second", ["new"])).toThrow(/занято/);
  expect(view(g, "new", false, new Set())).toMatchObject({
    me: id,
    voted: true,
    count: 1,
  });
  expect(view(g, "А", false, new Set()).me).toBeUndefined();
  expect(() =>
    change(g, { type: "vote", id, round: g.round }, "new", false, []),
  ).toThrow();
  reveal(g);
  move("third", []);
  expect(g.players[0]).toMatchObject({ id, score: 1, ready: true });
  change(g, { type: "next", round: g.round }, "", true, []);
  expect(() =>
    change(g, { type: "vote", id, round: g.round }, "А", false, []),
  ).toThrow();
});
test("ботов нельзя присвоить", () => {
  const g = demoLobby();
  expect(() =>
    change(
      g,
      { type: "join", name: g.players[0].name },
      "guest",
      false,
      [],
      new Set(),
    ),
  ).toThrow();
});
test("проверка сокращённой колоды, пустых и повторных вопросов", () => {
  const q = bans.deck()[0];
  const valid = (questions: unknown[]) =>
    banSchema.safeParse({ id: "bans", title: "Тест", questions }).success;
  expect(valid([q])).toBe(true);
  expect(valid([])).toBe(false);
  expect(valid([q, q])).toBe(false);
  expect(valid([{ ...q, text: "  " }])).toBe(false);
});
test("нельзя выпустить сравнение с равными ценами или пропавшей фотографией", () => {
  const q = compare.deck({})[0];
  expect(pair.safeParse(q).success).toBe(true);
  q.options[0].price = q.options[1].price;
  expect(pair.safeParse(q).success).toBe(false);
  q.options[0].price++;
  q.options[0].image = "/images/price-compare/missing-999.webp";
  expect(pair.safeParse(q).success).toBe(false);
});

import { placesFor, pointsLabel } from "../src/places.ts";
test.each([
  [
    [12, 12, 10, 8],
    [1, 1, 3, 4],
  ],
  [
    [12, 10, 10, 8],
    [1, 2, 2, 4],
  ],
  [
    [0, 0, 0, 0, 0],
    [1, 1, 1, 1, 1],
  ],
  [[8], [1]],
  [
    [4, 3],
    [1, 2],
  ],
])("места при счёте %j", (scores, expected) => {
  const ranks = placesFor(scores);
  expect(scores.map((s) => ranks.get(s))).toEqual(expected);
});
test("окончания в итогах", () => {
  expect([0, 1, 2, 11, 14, 21].map(pointsLabel)).toEqual([
    "0 баллов",
    "1 балл",
    "2 балла",
    "11 баллов",
    "14 баллов",
    "21 балл",
  ]);
});
