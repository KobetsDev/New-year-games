// The board is sorted by descending score. A shared place consumes all tied positions.
export function placesFor(scores: number[]) {
  const ranks = new Map<number, number>();
  scores.forEach((score, i) => {
    if (!ranks.has(score)) ranks.set(score, i + 1);
  });
  return ranks;
}
export function pointsLabel(score: number) {
  const n = score % 100;
  const noun =
    n >= 11 && n <= 14
      ? "баллов"
      : n % 10 === 1
        ? "балл"
        : n % 10 >= 2 && n % 10 <= 4
          ? "балла"
          : "баллов";
  return score + " " + noun;
}
