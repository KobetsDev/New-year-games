import type { State } from "../server/game";
export function BansAnswer({ state: g }: { state: State }) {
  const answer = g.options.find((p) => p.id === g.correctAnswer);
  return (
    <section className="explanation">
      <strong>Правильный ответ · {answer?.name}</strong>
      <p>{g.explanation}</p>
      {g.source && (
        <a href={g.source} target="_blank" rel="noreferrer">
          Источник ↗
        </a>
      )}
    </section>
  );
}
export const symbols: Record<string, string> = {
  banned: "🚫",
  proposed: "📋",
  fiction: "🤥",
};
