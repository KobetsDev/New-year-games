import Fastify from "fastify";
import files from "@fastify/static";
import { Server, type Socket } from "socket.io";
import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { z } from "zod";
import {
  restore,
  options,
  demoLobby,
  fresh,
  change,
  view,
  action,
  type Game,
} from "./game.ts";
if (existsSync(".env")) process.loadEnvFile();
const password = process.env.ADMIN_PASSWORD;
if (!password) throw Error("Задайте ADMIN_PASSWORD в .env");
const questions = z
  .array(z.string().trim().min(1))
  .min(1)
  .parse(JSON.parse(readFileSync("questions.json", "utf8")));
mkdirSync("data", { recursive: true });
const db = new DatabaseSync(process.env.DB_FILE || "data/game.sqlite");
db.exec(
  "CREATE TABLE IF NOT EXISTS room(id INTEGER PRIMARY KEY, state TEXT NOT NULL)",
);
const read = db.prepare("SELECT state FROM room WHERE id=?");
const save = db.prepare("INSERT OR REPLACE INTO room VALUES(?,?)");
function load(id: number, init: () => Game) {
  const row = read.get(id);
  return { id, game: row ? restore(JSON.parse(String(row.state))) : init() };
}
const normal = load(1, fresh);
const demo = load(2, demoLobby);
type Room = typeof normal;
const app = Fastify({ logger: { level: "warn" } });
const io = new Server(app.server, {
  maxHttpBufferSize: 4096,
  allowRequest: (req, done) => {
    const origin = req.headers.origin;
    done(null, !origin || origin.split("//")[1] === req.headers.host);
  },
});
const ip = Object.values(networkInterfaces())
  .flat()
  .find(
    (x) =>
      x?.family === "IPv4" &&
      !x.internal &&
      /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x.address),
  )?.address;
function clients(room: Room) {
  return [...io.sockets.sockets.values()].filter((s) => s.data.room === room);
}
function sync(room: Room) {
  const sockets = clients(room);
  const online = new Set<string>(sockets.map((s) => s.data.sid));
  for (const s of sockets) publish(s, room, online);
}
function publish(s: Socket, room: Room, online: Set<string>) {
  s.emit("state", {
    ...view(room.game, s.data.sid, !!s.data.admin, online),
    url: process.env.PUBLIC_URL || "",
    ip: process.env.PUBLIC_URL ? undefined : ip,
  });
}
function commit(room: Room, next: Game) {
  save.run(room.id, JSON.stringify(next));
  room.game = next;
  sync(room);
  if (room === demo) scheduleBot();
}
let timer: ReturnType<typeof setTimeout> | undefined;
function scheduleBot() {
  const g = demo.game;
  if (g.phase !== "VOTING") {
    clearTimeout(timer);
    timer = undefined;
    return;
  }
  const waiting = g.players.filter((p) => p.bot && !g.votes[p.id]);
  if (timer || !waiting.length) return;
  const bot = waiting[Math.floor(Math.random() * waiting.length)];
  timer = setTimeout(
    () => {
      timer = undefined;
      if (demo.game.round !== g.round || demo.game.phase !== "VOTING") return;
      const next = structuredClone(demo.game);
      const choices = options(next);
      const target = choices[Math.floor(Math.random() * choices.length)];
      change(
        next,
        { type: "vote", id: target.id, round: g.round },
        bot.session,
        false,
        questions,
      );
      try {
        commit(demo, next);
      } catch (err) {
        console.error("Ошибка записи демо", err);
      }
    },
    400 + Math.random() * 350,
  );
}
scheduleBot();
const failures = new Map<string, number[]>();
io.on("connection", (s) => {
  const sid = z
    .string()
    .regex(/^[a-f0-9]{48}$/)
    .safeParse(s.handshake.auth.sid);
  if (!sid.success) return s.disconnect();
  const room = s.handshake.auth.demo === true ? demo : normal;
  s.data.room = room;
  s.data.sid = sid.data;
  s.data.admin = false;
  function authenticate(value: unknown) {
    const key = s.handshake.address,
      now = Date.now();
    const recent = (failures.get(key) || []).filter((t) => now - t < 60000);
    if (recent.length >= 10) return s.emit("problem", "Повторите через минуту");
    if (value !== password) {
      failures.set(key, [...recent, now]);
      return s.emit("problem", "Неверный пароль");
    }
    failures.delete(key);
    s.data.admin = true;
  }
  if (s.handshake.auth.password !== undefined)
    authenticate(s.handshake.auth.password);
  s.on("login", (value) => {
    authenticate(value);
    if (s.data.admin) sync(room);
  });
  s.on("resume", (ack) => {
    if (typeof ack !== "function") return;
    ack();
    const online = new Set<string>(
      clients(room).map((client) => client.data.sid),
    );
    publish(s, room, online);
  });
  s.on("action", (value) => {
    const parsed = action.safeParse(value);
    if (!parsed.success)
      return s.emit(
        "problem",
        "Проверьте имя — до 18 букв, цифр, пробелов, точек или дефисов",
      );
    const next = structuredClone(room.game);
    try {
      // Resolve presence and persist synchronously so competing transfers cannot both succeed.
      const online =
        parsed.data.type === "join"
          ? new Set<string>(clients(room).map((client) => client.data.sid))
          : undefined;
      change(next, parsed.data, s.data.sid, s.data.admin, questions, online);
    } catch (e) {
      return s.emit("problem", (e as Error).message);
    }
    try {
      commit(room, next);
    } catch (error) {
      app.log.error({ err: error, room: room.id }, "Ошибка сохранения");
      return s.emit("problem", "Не удалось сохранить игру");
    }
  });
  s.on("disconnect", () => sync(room));
  sync(room);
});
app.get("/healthz", async () => {
  read.get(1);
  return { ok: true, revision: process.env.GAME_REVISION };
});
await app.register(files, { root: resolve("dist") });
for (const path of ["/admin", "/screen"])
  app.get(path, (_, reply) => reply.sendFile("index.html"));
const port = Number(process.env.PORT || 3000);
await app.listen({ port, host: process.env.HOST || "0.0.0.0" });
console.log(
  "http://localhost:" +
    (app.server.address() as import("node:net").AddressInfo).port,
  ip,
);
function shutdown() {
  clearTimeout(timer);
  io.close(() => db.close());
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
