import { randomUUID } from "node:crypto";
import { majority, type Ballots } from "./majority.ts";
import { z } from "zod";
import { bans, type Card } from "./bans.ts";
import {
  compare,
  costResult,
  privateKey,
  type Pair,
  type Personal,
} from "./price-compare.ts";
import recordings from "./recordings.json" with { type: "json" };

const clips = new Map(Object.entries(recordings));
function recordingFor(questions: string[], index: number) {
  const text = questions[index];
  const takes = clips.get(text);
  if (!takes) return;
  const previous = questions.slice(0, index).filter((q) => q === text).length;
  return "/audio/questions/" + takes[previous % takes.length];
}

const modules = { majority, bans, "price-compare": compare };
type Key = keyof typeof modules;
type RecordOfGame = {
  scores: { id: string; name: string; score: number }[];
  rounds: number;
};
export const action = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("join"),
    name: z
      .string()
      .trim()
      .min(1)
      .max(18)
      .regex(/^[\p{L}\p{M}\d ._-]+$/u),
  }),
  z.object({ type: z.literal("ready") }),
  z.object({
    type: z.literal("configure"),
    round: z.uuid(),
    key: privateKey,
    price: z.int().positive().nullable(),
    period: z.string().trim().max(40).optional(),
  }),
  z.object({ type: z.literal("remove"), id: z.uuid() }),
  z.object({
    type: z.literal("vote"),
    round: z.uuid(),
    id: z.union([
      z.uuid(),
      z.enum(["banned", "proposed", "fiction", "a", "b"]),
    ]),
  }),
  z.object({
    type: z.enum([
      "start",
      "next",
      "reveal",
      "finish",
      "reset",
      "rank",
      "break",
      "end",
    ]),
    game: z.enum(["majority", "bans", "price-compare"]).optional(),
    round: z.uuid(),
  }),
]);
type Player = {
  id: string;
  name: string;
  session: string;
  ready: boolean;
  score: number;
  bot?: boolean;
};
export type Game = {
  demo?: boolean;
  game: Key;
  completed: Partial<Record<Key, RecordOfGame>>;
  cards: Card[];
  pairs: Pair[];
  personal: Personal;
  phase:
    | "LOBBY"
    | "VOTING"
    | "REVEAL"
    | "FINISHED"
    | "INTERMISSION"
    | "GAME_RESULTS";
  players: Player[];
  votes: Ballots;
  index: number;
  round: string;
  rank: boolean;
  questions: string[];
};
export function fresh(): Game {
  return {
    phase: "LOBBY",
    game: "majority",
    completed: {},
    cards: [],
    pairs: [],
    personal: {},
    players: [],
    votes: {},
    index: 0,
    round: randomUUID(),
    rank: false,
    questions: [],
  };
}
export function demoLobby(): Game {
  const g = fresh();
  g.demo = true;
  g.players = [
    "Алиса",
    "Богдан",
    "Вера",
    "Глеб",
    "Даша",
    "Егор",
    "Женя",
    "Ира",
    "Кирилл",
    "Лена",
  ].map((name) => ({
    name,
    id: randomUUID(),
    session: "bot:" + randomUUID(),
    ready: true,
    score: 0,
    bot: true,
  }));
  return g;
}
function snapshot(g: Game): RecordOfGame {
  return {
    scores: g.players.map(({ id, name, score }) => ({ id, name, score })),
    rounds: g.index + 1,
  };
}
export function restore(raw: Game) {
  if (!raw.completed) {
    const g = { ...fresh(), ...raw };
    if (g.phase === "FINISHED") {
      g.completed.majority = snapshot(g);
      g.phase = "GAME_RESULTS";
    }
    return g;
  }
  return { ...fresh(), ...raw };
}
export function options(
  g: Game,
): { id: string; name: string; image?: string; detail?: string }[] {
  if (g.game === "price-compare") return compare.options(g.pairs[g.index]);
  return modules[g.game].options(g.players);
}
function tally(g: Game) {
  if (g.game === "price-compare")
    return compare.tally(
      g.votes,
      g.players.map((p) => p.id),
      g.pairs[g.index],
    );
  return modules[g.game].tally(
    g.votes,
    g.players.map((p) => p.id),
    g.cards[g.index],
  );
}
export function change(
  g: Game,
  a: z.infer<typeof action>,
  session: string,
  admin: boolean,
  questions: string[],
  online?: ReadonlySet<string>,
) {
  const me = g.players.find((p) => p.session === session);
  const ids = g.players.map((p) => p.id);
  const lobby = g.phase === "LOBBY" || g.phase === "INTERMISSION";
  if ("round" in a && a.round !== g.round) throw Error("Раунд сменился");
  if (a.type === "join") {
    if (me) return;
    const previous = g.players.find(
      (p) => p.name.toLowerCase() === a.name.toLowerCase(),
    );
    if (previous) {
      if (!online || previous.bot || online.has(previous.session))
        throw Error(
          "Это имя уже занято. Закройте игру на другом устройстве и повторите вход.",
        );
      // Keep the player id referenced by ballots and completed rounds.
      previous.session = session;
      return;
    }
    if (!lobby)
      throw Error("Укажите прежнее имя. Новые игроки могут войти в перерыве.");
    if (
      Object.values(g.completed).some((game) =>
        game.scores.some((p) => p.name.toLowerCase() === a.name.toLowerCase()),
      )
    )
      throw Error("Это имя уже есть в зачёте");
    g.players.push({
      name: a.name,
      id: randomUUID(),
      session,
      score: 0,
      ready: false,
    });
    return;
  }
  if (lobby && me && a.type === "ready") {
    me.ready = true;
    return;
  }
  if (g.phase === "VOTING" && me && a.type === "vote")
    return modules[g.game].vote(g.votes, me.id, a.id, ids);
  if (!admin) throw Error("Действие недоступно");
  if (lobby && a.type === "configure") {
    const personal = { ...g.personal };
    if (a.price === null) personal[a.key] = null;
    else {
      if (a.key === "rent" && !a.period) throw Error("Укажите срок аренды");
      personal[a.key] = {
        price: a.price,
        period: a.key === "rent" ? a.period : undefined,
      };
    }
    compare.deck(personal);
    g.personal = personal;
    return;
  }
  if (lobby && a.type === "remove") {
    if (g.players.some((p) => p.id === a.id && p.bot))
      throw Error("Боты остаются в деморежиме");
    g.players = g.players.filter((p) => p.id !== a.id);
    return;
  }
  if (a.type === "break" && g.phase === "GAME_RESULTS") {
    g.phase = "INTERMISSION";
    g.round = randomUUID();
    g.rank = false;
    return;
  }
  if (
    a.type === "end" &&
    (g.phase === "GAME_RESULTS" || g.phase === "INTERMISSION")
  ) {
    g.phase = "FINISHED";
    g.round = randomUUID();
    g.rank = false;
    return;
  }
  if (a.type === "reset" && g.phase === "FINISHED") {
    Object.assign(g, fresh(), {
      personal: g.personal,
      players: g.players.map((p) => ({ ...p, score: 0, ready: !!p.bot })),
    });
    return;
  }
  if (
    lobby &&
    a.type === "start" &&
    ids.length &&
    (!g.demo || g.players.some((p) => !p.bot)) &&
    g.players.every((p) => p.ready)
  ) {
    g.game = a.game ?? "majority";
    delete g.completed[g.game];
    for (const p of g.players) p.score = 0;
    g.cards = g.game === "bans" ? bans.deck() : [];
    g.pairs = g.game === "price-compare" ? compare.deck(g.personal) : [];
    g.questions =
      g.game === "price-compare"
        ? g.pairs.map(
            (q) =>
              "Что дороже? " +
              q.options.map((x) => x.title).join(" или ") +
              "?",
          )
        : g.game === "bans"
          ? g.cards.map((q) => q.text)
          : questions;
    g.votes = {};
    g.index = 0;
    g.rank = false;
    g.round = randomUUID();
    g.phase = "VOTING";
    return;
  }
  if (g.phase === "VOTING" && a.type === "reveal") {
    const winners = new Set(
      tally(g)
        .filter((r) => r.win)
        .flatMap((r) => r.voters),
    );
    for (const p of g.players) if (winners.has(p.id)) p.score++;
    g.phase = "REVEAL";
    return;
  }
  if (g.phase === "REVEAL") {
    if (a.type === "rank") {
      g.rank = !g.rank;
      return;
    }
    if (a.type === "finish") {
      g.completed[g.game] = snapshot(g);
      g.phase = "GAME_RESULTS";
      g.rank = false;
      g.round = randomUUID();
      return;
    }
    if (a.type === "next" && g.index + 1 < g.questions.length) {
      g.index++;
      g.round = randomUUID();
      g.votes = {};
      g.phase = "VOTING";
      g.rank = false;
      return;
    }
  }
  throw Error("Действие недоступно на этом этапе");
}
export function view(
  g: Game,
  session: string,
  admin: boolean,
  online: Set<string>,
) {
  const {
    votes,
    players,
    questions,
    cards,
    pairs,
    personal,
    completed,
    ...state
  } = g;
  const active = g.phase === "VOTING" || g.phase === "REVEAL";
  const program = active ? ("GAME_ACTIVE" as const) : g.phase;
  const revealed = g.phase === "REVEAL";
  const q = revealed ? cards[g.index] : undefined;
  const priceCard =
    revealed && g.game === "price-compare" ? pairs[g.index] : undefined;
  const me = players.find((p) => p.session === session)?.id;
  const board = new Map<
    string,
    {
      id: string;
      name: string;
      majority: number;
      bans: number;
      "price-compare": number;
      total: number;
    }
  >();
  function include(p: { id: string; name: string }) {
    if (!board.has(p.id))
      board.set(p.id, {
        id: p.id,
        name: p.name,
        majority: 0,
        bans: 0,
        "price-compare": 0,
        total: 0,
      });
    return board.get(p.id)!;
  }
  players.forEach(include);
  const games = (Object.keys(modules) as Key[]).map((id) => {
    const current = active && g.game === id;
    const saved = completed[id];
    for (const p of current ? players : (saved?.scores ?? [])) {
      const row = include(p);
      row[id] = p.score;
      row.total += p.score;
    }
    return {
      id,
      title: modules[id].title,
      status: current ? "Активна" : saved ? "Завершена" : "Не начата",
      result: saved,
    };
  });
  return {
    ...state,
    ...(admin && (g.phase === "LOBBY" || g.phase === "INTERMISSION")
      ? {
          settings: {
            rent: compare.enabled("rent", personal),
            donation: compare.enabled("donation", personal),
            count: compare.deck(personal).length,
          },
        }
      : {}),
    ...(priceCard ? costResult(priceCard) : {}),
    me,
    admin,
    program,
    games,
    board: [...board.values()].sort((a, b) => b.total - a.total),
    title: modules[g.game].title,
    options: active ? options(g) : [],
    total: questions.length,
    recording: active ? recordingFor(questions, g.index) : undefined,
    question: active ? questions[g.index] : undefined,
    count: active ? Object.keys(votes).length : 0,
    voted: active && !!(me && votes[me]),
    players: players.map(({ session, ...p }) => ({
      ...p,
      online: !!p.bot || online.has(session),
      voted: active && admin ? !!votes[p.id] : undefined,
    })),
    results: revealed ? tally(g) : [],
    ...(q
      ? {
          correctAnswer: q.correctAnswer,
          explanation: q.explanation,
          source: q.source,
        }
      : {}),
  };
}
export type State = ReturnType<typeof view>;
