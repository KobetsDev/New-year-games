export type Ballots = Record<string, string>;
export function tally(votes: Ballots, ids: string[]) {
  const groups = new Map(ids.map((id) => [id, [] as string[]]));
  for (const voter of ids) groups.get(votes[voter])?.push(voter);
  const rows = Array.from(groups, ([id, voters]) => ({ id, voters }))
    .filter((row) => row.voters.length)
    .sort((a, b) => b.voters.length - a.voters.length);
  return rows.map((row) => ({
    ...row,
    win: row.voters.length === rows[0].voters.length,
  }));
}
export const majority = {
  title: "Что выбрало большинство?",
  options: (players: { id: string; name: string }[]) =>
    players.map(({ id, name }) => ({ id, name })),
  vote(votes: Ballots, from: string, to: string, ids: string[]) {
    if (!ids.includes(to) || !ids.includes(from) || votes[from])
      throw Error("Голос уже принят или игрок недоступен");
    votes[from] = to;
  },
  tally,
};
