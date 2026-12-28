import { placesFor } from "./places";
import { Podium } from "./Podium";
import { PriceCompare, PriceSettings } from "./PriceCompare";
import { BansAnswer, symbols } from "./Bans";
import { Narrator } from "./Narrator";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import { QRCodeSVG } from "qrcode.react";
import {
  Bot,
  ArrowRight,
  CircleHelp,
  UserRound,
  LockKeyhole,
  Snowflake,
  X,
  Crown,
  Check,
  Trophy,
  Maximize,
  Trash2,
} from "lucide-react";
import confetti from "canvas-confetti";
import type { State } from "../server/game";
import "@fontsource/montserrat/cyrillic-500.css";
import "@fontsource/montserrat/500.css";
import "@fontsource/montserrat/700.css";
import "@fontsource/playfair-display/700.css";
import "@fontsource/playfair-display/700-italic.css";
import "./style.css";

const host = location.pathname === "/admin",
  tv = location.pathname === "/screen";
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
// A screen or host tab must not keep an absent participant online.
const sid = host || tv ? newId() : (localStorage.sid ||= newId());
const demo = new URLSearchParams(location.search).get("demo") === "1";
const socket = io({ auth: { sid, demo }, autoConnect: false });
const send = (type: string, data = {}) => {
  if (socket.connected) socket.emit("action", { type, ...data });
};
const snow = Array.from({ length: 65 }, (_, i) => (
  <i
    key={i}
    style={{
      left: Math.random() * 100 + "%",
      animationDuration: 9 + Math.random() * 18 + "s",
      animationDelay: -Math.random() * 28 + "s",
      width: 1 + Math.random() * 3,
    }}
  />
));
type Room = State & { url: string; ip?: string };
function Pages({
  children,
  size = 12,
}: {
  children: React.ReactNode[];
  size?: number;
}) {
  const [page, setPage] = useState(0);
  const pages = Math.ceil(children.length / size);
  useEffect(() => {
    if (!tv || pages <= 1) return;
    const timer = setInterval(() => setPage((p) => (p + 1) % pages), 7000);
    return () => clearInterval(timer);
  }, [pages]);
  if (!tv || pages <= 1) return <>{children}</>;
  const start = (page % pages) * size;
  return (
    <>
      {children.slice(start, start + size)}
      <small className="pagination">
        Страница {(page % pages) + 1} из {pages}
      </small>
    </>
  );
}
function App() {
  const [g, set] = useState<Room>(),
    [error, fail] = useState(""),
    [name, input] = useState(""),
    [help, show] = useState(false),
    [connected, status] = useState(false);
  useEffect(() => {
    socket
      .on("state", (data) => {
        set(data);
        status(true);
      })
      .on("connect", () => fail(""))
      .on("problem", fail)
      .on("connect_error", () => status(false))
      .on("disconnect", () => status(false))
      .connect();
    const resume = () => {
      if (document.hidden) return;
      if (!socket.connected) socket.connect();
      else
        socket.timeout(4000).emit("resume", (err: Error | null) => {
          if (err && socket.connected && !document.hidden)
            socket.disconnect().connect();
        });
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    window.addEventListener("pageshow", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("pageshow", resume);
      socket.removeAllListeners().disconnect();
    };
  }, []);
  useEffect(() => {
    if (g?.phase === "FINISHED" || g?.phase === "GAME_RESULTS")
      for (const x of [0.04, 0.96])
        confetti({
          particleCount: 65,
          spread: 60,
          angle: x < 0.5 ? 63 : 117,
          origin: { x, y: 0.75 },
          colors: ["#ffd380", "#fff8dc", "#df3830"],
          disableForReducedMotion: true,
        });
  }, [g?.phase]);
  useEffect(() => {
    fail("");
  }, [g?.round, g?.phase, g?.admin, g?.me]);
  const [beat, setBeat] = useState(0);
  const indexed = g?.phase === "REVEAL" && !!g.rentBase;
  useEffect(() => {
    setBeat(0);
    if (!indexed) return;
    const timers = [900, 1320, 1740].map((delay, i) =>
      setTimeout(() => setBeat(i + 1), delay),
    );
    return () => timers.forEach(clearTimeout);
  }, [indexed, g?.round]);
  if (!g) return <p role="status">Подключаемся к игре…</p>;
  const { players, phase, results, count, round, index, total } = g;
  const me = players.find((p) => p.id === g.me),
    n = players.length,
    pause = phase === "INTERMISSION",
    lobby = phase === "LOBBY" || pause,
    price = g.game === "price-compare",
    bans = g.game === "bans",
    ended = phase === "FINISHED",
    vote = phase === "VOTING",
    final = ended || phase === "GAME_RESULTS";
  const names = new Map(players.map((p) => [p.id, p.name]));
  const label = (id: string) => names.get(id)!;
  const url = new URL(location.origin);
  if (["localhost", "127.0.0.1"].includes(url.hostname) && g.ip)
    url.hostname = g.ip;
  const link =
    (g.url || url.origin).replace(/\/$/, "") + (g.demo ? "/?demo=1" : "");
  function switchRoom() {
    const next = !g?.demo;
    history.replaceState(null, "", next ? "/admin?demo=1" : "/admin");
    socket.disconnect();
    socket.auth = { sid, demo: next, password: name };
    socket.connect();
  }
  const entry = host ? !g.admin : !tv && !me;
  const ranking = (
    ended ? g.board.map((p) => ({ ...p, score: p.total })) : [...players]
  ).sort((a, b) => b.score - a.score);
  const places = placesFor(ranking.map((p) => p.score));
  const winners = ranking.filter((p) => p.score === ranking[0].score);
  const points = results.filter((r) => r.win).flatMap((r) => r.voters);
  const doIt = (type: string) => send(type, { round });
  const score = (
    <section>
      <h2>{final ? "Итоговый рейтинг" : "Рейтинг"}</h2>
      <div className="grid">
        <Pages size={12}>
          {ranking.map((p) => (
            <div
              key={p.id}
              className={"row " + (places.get(p.score) === 1 ? "gold" : "")}
            >
              <b>{places.get(p.score)}.</b>
              <span>{p.name}</span>
              {p.score}
            </div>
          ))}
        </Pages>
      </div>
    </section>
  );
  const startsAllowed =
    n > 0 &&
    (!g.demo || players.some((p) => !p.bot)) &&
    players.every((p) => p.ready);
  const overallPlaces = placesFor(g.board.map((p) => p.total));
  const globalScore = (
    <section className="standings">
      <h2>Общий зачёт</h2>
      <div className="standing headings">
        <span>Игрок</span>
        <abbr title="Что выбрало большинство?">Большинство</abbr>
        <abbr title="Уже запретили или ещё нет?">Запреты</abbr>
        <abbr title="Что дороже?">Цены</abbr>
        <b>Всего</b>
      </div>
      <Pages size={pause ? 7 : 10}>
        {g.board.map((p) => {
          const place = overallPlaces.get(p.total)!;
          return (
            <div
              key={p.id}
              className={
                "standing " +
                (place === 1 ? "gold" : "") +
                (p.id === g.me && !tv && !host ? " own" : "")
              }
            >
              <span>
                {place}. {p.name}
              </span>
              <div>{p.majority}</div>
              <div>{p.bans}</div>
              <div>{p["price-compare"]}</div>
              <b>{p.total}</b>
            </div>
          );
        })}
      </Pages>
    </section>
  );
  const program = (
    <div className="program">
      {g.games.map((item) => (
        <div key={item.id} className="module">
          <small>{item.status}</small>
          <h2>{item.title}</h2>
          {item.id === "price-compare" && lobby && (
            <PriceSettings state={g} send={send} />
          )}
          {item.result && (
            <details>
              <summary>Результаты · {item.result.rounds} вопр.</summary>
              {[...item.result.scores]
                .sort((a, b) => b.score - a.score)
                .map((p) => (
                  <div key={p.id} className="row">
                    <span>{p.name}</span>
                    {p.score}
                  </div>
                ))}
            </details>
          )}
          {lobby && (
            <button
              disabled={!startsAllowed}
              onClick={() => {
                if (
                  !item.result ||
                  confirm(
                    "Заменить прошлые баллы за «" +
                      item.title +
                      "»? Остальные игры сохранятся.",
                  )
                )
                  send("start", { game: item.id, round });
              }}
            >
              {item.result
                ? "Перезапустить"
                : item.id === "majority"
                  ? "Начать игру"
                  : "Запустить игру"}
              <ArrowRight size={19} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
  const endButton = (
    <button
      className="choice"
      onClick={() => {
        if (confirm("Завершить весь вечер и показать общий зачёт?"))
          doIt("end");
      }}
    >
      Завершить программу
    </button>
  );
  const list = (
    <section>
      <h2>Игроки · {n}</h2>
      {!n && <p>Ждём первых игроков</p>}
      <div className="grid">
        <Pages size={10}>
          {players.map((p) => (
            <div className="row" key={p.id}>
              {p.bot && <Bot size={19} aria-label="Бот" />}
              <span>{p.name}</span>
              <small>
                {!p.online
                  ? "Нет связи"
                  : lobby
                    ? p.ready
                      ? "Готов"
                      : "В лобби"
                    : p.voted
                      ? "Голос принят"
                      : "Ждём"}
              </small>
              {host && lobby && !p.bot && (
                <button
                  className="icon"
                  aria-label={"Удалить " + p.name}
                  onClick={() => send("remove", { id: p.id })}
                >
                  <Trash2 size={17} />
                </button>
              )}
            </div>
          ))}
        </Pages>
      </div>
    </section>
  );
  return (
    <>
      <div className="snow">{snow}</div>
      {!connected && (
        <aside role="status">
          Восстанавливаем связь… Дождитесь подключения
        </aside>
      )}
      {entry ? (
        <main className="entry">
          <div className="orn">
            <Snowflake size={34} strokeWidth={1.4} />
          </div>
          <h1>
            Новогодние
            <br />
            <em>игры</em>
          </h1>
          {g.demo && (
            <p className="badge">
              <Bot size={20} /> Демо · 10 ботов
            </p>
          )}
          {host && <h2>Вход для ведущего</h2>}
          {!host && !lobby && (
            <p>
              {ended
                ? "Вечер завершён."
                : "Игра уже идёт. В перерыве здесь откроется вход."}{" "}
              Чтобы вернуться, введите прежнее имя.
            </p>
          )}
          {
            <form
              onSubmit={(e) => {
                e.preventDefault();
                fail("");
                if (host) {
                  socket.auth = { sid, demo: !!g.demo, password: name };
                  socket.emit("login", name);
                } else send("join", { name });
              }}
            >
              <label>
                {host ? <LockKeyhole /> : <UserRound />}
                <input
                  required
                  maxLength={host ? 128 : 18}
                  type={host ? "password" : "text"}
                  placeholder={host ? "Пароль" : "Ваше имя"}
                  value={name}
                  onChange={(e) => {
                    input(e.target.value);
                    fail("");
                  }}
                />
              </label>
              <button disabled={!connected}>
                {host ? "Войти" : "Войти в игру"}
                <ArrowRight />
              </button>
            </form>
          }
          {error && <p role="alert">{error}</p>}
          {!host && (
            <button className="link" onClick={() => show(true)}>
              <CircleHelp size={18} />
              Как играть
            </button>
          )}
        </main>
      ) : (
        <main
          inert={!connected}
          className={tv ? "tv" : host ? "host" : "player"}
        >
          {tv && document.fullscreenEnabled && (
            <button
              className="icon full"
              aria-label="На весь экран"
              onClick={() =>
                document.fullscreenElement
                  ? document.exitFullscreen()
                  : document.documentElement.requestFullscreen()
              }
            >
              <Maximize />
            </button>
          )}
          <header>
            <Snowflake />
            {host ? "Ведущий" : tv ? "Новогодние игры" : me?.name}
            {!host && !tv && (
              <>
                <Trophy size={18} />
                {g.board.find((p) => p.id === me?.id)?.total} за вечер
              </>
            )}
          </header>
          {!ended && (tv || host) && (
            <Narrator
              beat={indexed ? beat : 0}
              recording={vote ? g.recording : undefined}
              question={vote ? g.question : undefined}
              round={round}
            />
          )}
          {g.demo ? (
            <div className="demo">
              <div className="badge">
                <Bot size={20} /> Демо · 10 ботов
              </div>
              {host && (
                <>
                  <a href="/?demo=1" target="_blank">
                    Открыть участника ↗
                  </a>
                  <a href="/screen?demo=1" target="_blank">
                    Общий экран ↗
                  </a>
                  <button className="link" onClick={switchRoom}>
                    Выйти из демо
                  </button>
                </>
              )}
            </div>
          ) : (
            host && (
              <button className="link" onClick={switchRoom}>
                <Bot size={20} /> Демо с 10 ботами
              </button>
            )
          )}
          {host && g.demo && lobby && (
            <p>
              {!players.some((p) => !p.bot)
                ? "Откройте вкладку участника, введите имя и нажмите «Готово»."
                : players.every((p) => p.ready)
                  ? "Все готовы. Можно начинать!"
                  : "Ждём готовности всех участников."}
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          {lobby ? (
            <>
              <h1>
                {pause
                  ? "Перерыв"
                  : host
                    ? "Игровая программа"
                    : "Новогодние игры"}
              </h1>
              {pause && <p>Вход открыт · Ждём следующую игру</p>}
              {host && program}
              {!host && !pause && (
                <p>{g.games.map((x) => x.title).join("  •  ")}</p>
              )}
              <div className={tv ? "split" : ""}>
                {tv && (
                  <section>
                    <QRCodeSVG value={link} marginSize={3} size={230} />
                    <p>{link}</p>
                  </section>
                )}
                {!tv &&
                  !host &&
                  (me?.ready ? (
                    <p>
                      <Check /> Вы готовы! Ждём начала игры
                    </p>
                  ) : (
                    <button onClick={() => send("ready")}>
                      Готово <Check />
                    </button>
                  ))}
                {pause && tv ? globalScore : list}
              </div>
              {pause && !tv && globalScore}
              {host && (
                <>
                  {pause && <nav>{endButton}</nav>}
                  {!g.demo && (
                    <a href="/screen" target="_blank">
                      Открыть общий экран ↗
                    </a>
                  )}
                </>
              )}
            </>
          ) : (
            <>
              {ended ? (
                <Podium board={g.board} places={overallPlaces} Pages={Pages} />
              ) : final ? (
                <>
                  <div className="counter">{g.title}</div>
                  <Crown size={48} />
                  <h1>
                    {winners.length === 1 ? "Победитель" : "Победители"} —{" "}
                    {tv && winners.length > 4
                      ? winners.length
                      : winners.map((p) => p.name).join(", ")}
                  </h1>
                  {score}
                  {!tv && globalScore}
                  {host && program}
                </>
              ) : tv && g.rank ? (
                score
              ) : (
                <>
                  <div className="counter">
                    {(!price || !vote) && g.title + " · "}Вопрос {index + 1} из{" "}
                    {total}
                  </div>
                  {price ? (
                    <>
                      <PriceCompare
                        key={round}
                        state={g}
                        beat={beat}
                        player={!host && !tv}
                        send={send}
                      />
                      {vote && (
                        <>
                          <p>
                            Проголосовали {count} из {n}
                          </p>
                          <progress value={count} max={n} />
                          {host && list}
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <h1>{g.question}</h1>
                      {vote ? (
                        <>
                          <p>
                            Проголосовали {count} из {n}
                          </p>
                          <progress value={count} max={n} />
                          {bans && (
                            <p className="hint">
                              Россия с 2022 года · За верный ответ +1 балл
                            </p>
                          )}
                          {bans && (tv || host) && (
                            <div className="categories">
                              {g.options.map((o) => (
                                <div className="row" key={o.id}>
                                  {symbols[o.id]} {o.name}
                                </div>
                              ))}
                            </div>
                          )}
                          {host
                            ? list
                            : !tv &&
                              (g.voted ? (
                                <h2>Голос принят ✓</h2>
                              ) : (
                                <section>
                                  <p>
                                    {bans
                                      ? "Выберите один ответ."
                                      : "Можно выбрать себя."}{" "}
                                    Голос изменить нельзя.
                                  </p>
                                  <div className={bans ? "answers" : "grid"}>
                                    {g.options.map((p) => (
                                      <button
                                        key={p.id}
                                        className="choice"
                                        onClick={() =>
                                          send("vote", { id: p.id, round })
                                        }
                                      >
                                        {bans && (
                                          <span aria-hidden="true">
                                            {symbols[p.id]}
                                          </span>
                                        )}
                                        {p.name}
                                      </button>
                                    ))}
                                  </div>
                                </section>
                              ))}
                        </>
                      ) : (
                        <>
                          {bans && <BansAnswer state={g} />}
                          <h2>
                            {count
                              ? "Получают +1 балл · " + points.length
                              : "Никто не проголосовал"}
                          </h2>
                          {!tv && !host && (
                            <p>
                              {points.includes(g.me!)
                                ? "Вы получаете +1 балл"
                                : "Вы получили 0 баллов"}
                            </p>
                          )}
                          <div className="grid">
                            <Pages size={9}>
                              {results.map((r, i) => (
                                <div
                                  key={r.id}
                                  className={"result " + (r.win ? "gold" : "")}
                                  style={{
                                    animationDelay: (i % 12) * 0.1 + "s",
                                  }}
                                >
                                  <div className="row">
                                    {r.win && <Crown size={19} />}
                                    <span>
                                      {bans
                                        ? g.options.find((p) => p.id === r.id)
                                            ?.name
                                        : label(r.id)}
                                    </span>
                                    {r.voters.length}
                                  </div>
                                  <small>
                                    {r.voters.map(label).join(", ") ||
                                      "Нет голосов"}
                                  </small>
                                </div>
                              ))}
                            </Pages>
                          </div>
                        </>
                      )}
                    </>
                  )}
                  {!tv && (
                    <details>
                      <summary>Посмотреть рейтинг</summary>
                      {score}
                      {globalScore}
                    </details>
                  )}
                </>
              )}
              {host && !final && (
                <details>
                  <summary>Игровая программа</summary>
                  {program}
                </details>
              )}
              {host && (
                <nav>
                  {vote ? (
                    <button onClick={() => doIt("reveal")}>
                      Раскрыть результаты
                    </button>
                  ) : (
                    !final && (
                      <>
                        {index + 1 < total && (
                          <button onClick={() => doIt("next")}>
                            Следующий вопрос
                          </button>
                        )}
                        <button className="choice" onClick={() => doIt("rank")}>
                          {g.rank ? "Вернуть результаты" : "Рейтинг на экране"}
                        </button>
                        <button
                          className="choice"
                          onClick={() => {
                            if (
                              index + 1 === total ||
                              confirm("Завершить игру досрочно?")
                            )
                              doIt("finish");
                          }}
                        >
                          Завершить игру
                        </button>
                      </>
                    )
                  )}
                  {phase === "GAME_RESULTS" && (
                    <>
                      <button onClick={() => doIt("break")}>Перерыв</button>
                      {endButton}
                    </>
                  )}
                  {ended && (
                    <button
                      onClick={() => {
                        if (confirm("Обнулить баллы всех игр и открыть лобби?"))
                          doIt("reset");
                      }}
                    >
                      Новый вечер
                    </button>
                  )}
                </nav>
              )}
            </>
          )}
        </main>
      )}
      {help && (
        <div className="overlay" onClick={() => show(false)}>
          <article role="dialog" onClick={(e) => e.stopPropagation()}>
            <button
              className="icon"
              aria-label="Закрыть"
              onClick={() => show(false)}
            >
              <X />
            </button>
            <h2>Что выбрало большинство?</h2>
            <p>Введите имя и нажмите «Готово» в лобби.</p>
            <p>
              В каждом раунде выберите одного игрока. Можно голосовать за себя.
              Изменить голос нельзя.
            </p>
            <p>
              Угадайте самый популярный ответ и получите +1 балл. При ничьей
              засчитываются все лидеры.
            </p>
            <h2>Уже запретили или ещё нет?</h2>
            <p>
              Определите, что произошло в России с 2022 года. Выберите
              действующий запрет, реальное предложение или выдумку. За верный
              ответ получите +1 балл.
            </p>
            <h2>Что дороже?</h2>
            <p>
              Выберите более дорогой вариант и подтвердите выбор. Правильный
              ответ приносит +1 балл.
            </p>
            <p>Баллы за все игры суммируются.</p>
            <p>
              Ведущий раскроет, кто за кого голосовал. За пропуск — 0 баллов.
            </p>
            <button onClick={() => show(false)}>Понятно</button>
          </article>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
