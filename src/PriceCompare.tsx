import { useState } from "react";
import { Check, Crown } from "lucide-react";
import type { State } from "../server/game";
import "./price.css";

const rub = (price: number) => price.toLocaleString("ru-RU") + " ₽";
const votes = (n: number) =>
  n +
  " " +
  (n % 100 >= 11 && n % 100 <= 14
    ? "голосов"
    : n % 10 === 1
      ? "голос"
      : n % 10 >= 2 && n % 10 <= 4
        ? "голоса"
        : "голосов");
type Send = (type: string, data: object) => void;

export function PriceSettings({
  state: g,
  send,
}: {
  state: State;
  send: Send;
}) {
  if (!g.settings) return null;
  const settings = g.settings;
  return (
    <details className="settings">
      <summary>{settings.count} сравнений · Настроить</summary>
      <small>
        Цены уже заданы. Здесь можно изменить их или пропустить пару.
      </small>
      {(["rent", "donation"] as const).map((key) => {
        const title = key === "rent" ? "Аренда у Игоря" : "Привет от Полины";
        return (
          <form
            key={key + settings[key]}
            onSubmit={(e) => {
              e.preventDefault();
              const fields = new FormData(e.currentTarget);
              send("configure", {
                key,
                price: Number(fields.get("cost")),
                period: fields.get("period") || undefined,
                round: g.round,
              });
              e.currentTarget.reset();
            }}
          >
            <b>
              {title}
              {settings[key] ? " ✓" : ""}
            </b>
            <input
              required
              name="cost"
              type="number"
              min="1"
              step="1"
              placeholder="Сумма, ₽"
              aria-label={title}
            />
            {key === "rent" && (
              <input
                name="period"
                required
                maxLength={40}
                placeholder="Срок, например за сутки"
                aria-label="Срок аренды"
              />
            )}
            <button className="choice">
              {settings[key] ? "Обновить" : "Добавить"}
            </button>
            {settings[key] && (
              <button
                type="button"
                className="link"
                onClick={() =>
                  send("configure", { key, price: null, round: g.round })
                }
              >
                Пропустить пару
              </button>
            )}
          </form>
        );
      })}
    </details>
  );
}
export function PriceCompare({
  state: g,
  player,
  beat,
  send,
}: {
  state: State;
  player: boolean;
  beat: number;
  send: Send;
}) {
  const [selected, pick] = useState("");
  const choosing = player && g.phase === "VOTING" && !g.voted;
  const names = new Map(g.players.map((p) => [p.id, p.name]));
  const winner = g.results.find((r) => r.win);
  const gained = winner?.voters.includes(g.me!);
  const steps = g.rentSteps ?? [];
  const increase = steps.slice(0, beat).reduce((sum, step) => sum + step, 0);
  const indexing = !!g.rentBase && beat < 3;
  const revealed = g.phase === "REVEAL";
  return (
    <div className={"comparison " + (revealed ? "revealed" : "")}>
      <h1>{revealed ? "Результаты" : "Что дороже?"}</h1>
      <div className="pair">
        {g.options.map((o, i) => {
          const row = g.results.find((r) => r.id === o.id);
          const rent = i === 0 && g.rentBase;
          const active = choosing && selected === o.id;
          const amount = row?.voters.length || 0;
          const percent = !g.count
            ? 0
            : i === 0
              ? Math.round((amount * 100) / g.count)
              : 100 - Math.round(((g.count - amount) * 100) / g.count);
          const content = (
            <>
              <div className="product">
                <img src={o.image} alt="" />
                <b>
                  {row?.win && !indexing ? (
                    <Crown size={20} />
                  ) : active ? (
                    <Check size={20} />
                  ) : i ? (
                    "Б"
                  ) : (
                    "А"
                  )}
                </b>
              </div>
              <div className="productTitle">{o.name}</div>
              {o.detail && <div className="subtitle">{o.detail}</div>}
            </>
          );
          if (choosing)
            return (
              <button
                key={o.id}
                className="priceCard"
                aria-pressed={active}
                onClick={() => pick(o.id)}
              >
                {content}
              </button>
            );
          return (
            <div
              key={o.id}
              className={"priceCard " + (row?.win && !indexing ? "winner" : "")}
            >
              {content}
              {row && g.prices && (
                <div className="priceStats">
                  <strong
                    className={rent && beat ? "rent-bump" : ""}
                    key={rent ? beat : 0}
                  >
                    {rub(rent ? rent + increase : g.prices[o.id])}
                  </strong>
                  {rent && (
                    <span className="rent-note">
                      {beat > 0 && (
                        <span className="rent-add" key={beat}>
                          +{rub(steps[beat - 1])}
                        </span>
                      )}
                      {indexing
                        ? beat
                          ? "+" + rub(increase) + " за месяц"
                          : "Аренда за месяц"
                        : "Индексация арендной платы"}
                    </span>
                  )}
                  <div>
                    {votes(amount)} · {percent}%
                  </div>
                  <div className="bar">
                    <div style={{ width: percent + "%" }} />
                  </div>
                  <small>
                    {row.voters.map((id) => names.get(id)).join(", ") ||
                      "Нет голосов"}
                  </small>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {choosing && (
        <button
          className="confirmPrice"
          disabled={!selected}
          onClick={() => send("vote", { id: selected, round: g.round })}
        >
          Подтвердить выбор <Check size={19} />
        </button>
      )}
      {!revealed && player && g.voted && (
        <p role="status">Голос принят ✓ Ждём результатов</p>
      )}
      {revealed && !indexing && g.difference !== undefined && (
        <div className="delta">
          <div>
            Разница в стоимости <strong>{rub(g.difference)}</strong>
          </div>
          {player ? (
            <p>{gained ? "Вы получаете +1 балл" : "Вы получили 0 баллов"}</p>
          ) : (
            <p>
              {g.count
                ? "Получают +1 балл · " + winner?.voters.length
                : "Никто не проголосовал"}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
