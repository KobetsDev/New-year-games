import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { io } from "socket.io-client";
import type { State } from "../server/game.ts";

const dir = mkdtempSync(join(tmpdir(), "winter-load-"));
const password = randomBytes(16).toString("hex");
const child = spawn(process.execPath, ["server/index.ts"], {
  env: {
    ...process.env,
    PORT: "0",
    HOST: "127.0.0.1",
    ADMIN_PASSWORD: password,
    DB_FILE: join(dir, "test.sqlite"),
  },
  stdio: ["ignore", "pipe", "inherit"],
});
const sockets: ReturnType<typeof io>[] = [];
const states: State[] = [];
let problem = "";
async function until(check: () => boolean) {
  const end = Date.now() + 15000;
  while (!check()) {
    if (problem || Date.now() > end)
      throw Error(problem || "Нет синхронизации: " + check);
    await delay(10);
  }
}
try {
  const [line] = await Promise.race([
    once(child.stdout, "data"),
    once(child, "exit").then(() => {
      throw Error("Сервер остановлен");
    }),
  ]);
  const url = String(line).split(" ")[0].replace("localhost", "127.0.0.1");
  assert.equal((await fetch(url + "/healthz")).status, 200);
  for (let i = 0; i < 32; i++) {
    const s = io(url, {
      auth: {
        sid: randomBytes(24).toString("hex"),
        password: i === 0 ? password : undefined,
      },
      transports: ["websocket"],
    });
    sockets.push(s);
    s.on("state", (g: State) => {
      states[i] = g;
    });
    s.on("problem", (message) => {
      problem = message;
    });
  }
  const [admin, , ...players] = sockets;
  const all = (test: (g: State) => boolean) =>
    sockets.every((_, i) => states[i] && test(states[i]));
  await until(() => all((g) => g.phase === "LOBBY"));
  assert(states[0].admin && !states[1].admin);
  players.forEach((s, i) =>
    s.emit("action", { type: "join", name: "Гость" + i }),
  );
  await until(() => all((g) => g.players.length === 30));
  players.forEach((s) => s.emit("action", { type: "ready" }));
  await until(() => all((g) => g.players.every((p) => p.ready)));
  const scores = new Map(states[0].players.map((p) => [p.id, 0]));
  const act = (type: string, game?: string) =>
    admin.emit("action", { type, game, round: states[0].round });
  let rounds = 0;
  for (const game of ["majority", "bans", "price-compare"]) {
    act("start", game);
    for (let index = 0; ; index++) {
      await until(() =>
        all(
          (g) => g.phase === "VOTING" && g.index === index && g.game === game,
        ),
      );
      const { options, round, total } = states[0];
      assert(
        all(
          (g) =>
            g.round === round &&
            !("prices" in g) &&
            !("correctAnswer" in g) &&
            !g.results.length,
        ),
      );
      const choices = players.map(
        (_, i) => options[i % (game === "majority" ? 2 : options.length)].id,
      );
      players.forEach((s, i) =>
        s.emit("action", { type: "vote", round, id: choices[i] }),
      );
      await until(() => all((g) => g.count === 30));
      assert(states.slice(2).every((g) => g.voted));
      act("reveal");
      await until(() => all((g) => g.phase === "REVEAL"));
      const result = states[0];
      assert.equal(result.results.flatMap((r) => r.voters).length, 30);
      choices.forEach((choice, i) => {
        const id = states[i + 2].me!;
        const row = result.results.find((r) => r.id === choice)!;
        assert(row.voters.includes(id));
        if (game === "majority" || result.correctAnswer === choice)
          scores.set(id, scores.get(id)! + 1);
      });
      for (const g of states) {
        assert.deepEqual(g.results, result.results);
        assert.deepEqual(g.board, result.board);
        for (const p of g.board) assert.equal(scores.get(p.id), p.total);
      }
      rounds++;
      if (index + 1 === total) break;
      act("next");
    }
    act("finish");
    await until(() => all((g) => g.phase === "GAME_RESULTS"));
    act("break");
    await until(() => all((g) => g.phase === "INTERMISSION"));
  }
  act("end");
  await until(() => all((g) => g.phase === "FINISHED"));
  assert(all((g) => g.board.every((p) => scores.get(p.id) === p.total)));
  act("reset");
  await until(() =>
    all((g) => g.phase === "LOBBY" && g.board.every((p) => p.total === 0)),
  );
  assert(!problem, problem);
  console.log(
    "OK: 30 игроков + ведущий + ТВ,",
    rounds,
    "раундов,",
    rounds * 30,
    "голосов",
  );
} finally {
  sockets.forEach((s) => s.disconnect());
  if (child.exitCode === null) {
    child.kill();
    await once(child, "exit");
  }
  rmSync(dir, { recursive: true, force: true });
}
