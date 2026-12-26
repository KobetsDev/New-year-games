import { pointsLabel } from "./places";
import { Crown } from "lucide-react";
import type { State } from "../server/game";

export function Podium({
  board,
  places,
  Pages,
}: {
  board: State["board"];
  places: Map<number, number>;
  Pages: React.ComponentType<{ children: React.ReactNode[]; size: number }>;
}) {
  const groups = [2, 1, 3]
    .map((place) => ({
      place,
      players: board.filter((p) => places.get(p.total) === place),
    }))
    .filter((group) => group.players.length);
  const rest = board.filter((p) => places.get(p.total)! > 3);
  return (
    <section className="finale">
      <h1>Итоги вечера</h1>
      <div className="podium">
        {groups.map(({ place, players }) => (
          <div key={place} className={"tier tier" + place} data-place={place}>
            {place === 1 && <Crown aria-hidden size={34} />}
            <div className="laureates">
              <Pages size={2}>
                {players.map((p) => (
                  <strong key={p.id}>{p.name}</strong>
                ))}
              </Pages>
            </div>
            <span>{pointsLabel(players[0].total)}</span>
            <div className="step" aria-label={place + " место"}>
              {place}
            </div>
          </div>
        ))}
      </div>
      {!!rest.length && (
        <div className="runners">
          <Pages size={5}>
            {rest.map((p) => (
              <div key={p.id} className="runner">
                <b>{places.get(p.total)}.</b>
                <span>{p.name}</span>
                <strong>{pointsLabel(p.total)}</strong>
              </div>
            ))}
          </Pages>
        </div>
      )}
    </section>
  );
}
