import type { Ballots } from "./majority.ts";

export function quizOptions(choices: Readonly<Record<string, string>>) {
  return {
    vote(votes: Ballots, from: string, to: string, ids: string[]) {
      if (!Object.hasOwn(choices, to) || !ids.includes(from) || votes[from])
        throw Error("Голос уже принят или ответ недоступен");
      votes[from] = to;
    },
    results(
      votes: Ballots,
      ids: string[],
      correct: string,
      order = Object.keys(choices),
    ) {
      return order.map((id) => ({
        id,
        win: id === correct,
        voters: ids.filter((p) => votes[p] === id),
      }));
    },
  };
}
