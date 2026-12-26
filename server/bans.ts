import { quizOptions } from "./quiz.ts";
import { z } from "zod";
import { readFileSync } from "node:fs";
import { randomInt } from "node:crypto";
import type { Ballots } from "./majority.ts";

const answers = {
  banned: "Запретили",
  proposed: "Предложили запретить",
  fiction: "Выдумка",
};
const card = z.object({
  id: z.string().min(1),
  text: z.string().trim().min(1),
  correctAnswer: z.enum(["banned", "proposed", "fiction"]),
  explanation: z.string().trim().min(1),
  source: z.httpUrl().nullable().optional(),
  checkedAt: z.iso.date().optional(),
});
export type Card = z.infer<typeof card>;
export const banSchema = z.object({
  id: z.literal("bans"),
  title: z.string().min(1),
  questions: z
    .array(card)
    .min(1)
    .refine((q) => new Set(q.map((x) => x.id)).size === q.length),
});
const config = banSchema.parse(JSON.parse(readFileSync("bans.json", "utf8")));
const quiz = quizOptions(answers);
export const bans = {
  title: config.title,
  deck() {
    const cards = [...config.questions];
    for (let i = cards.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards;
  },
  options: () => Object.entries(answers).map(([id, name]) => ({ id, name })),
  vote: quiz.vote,
  tally(votes: Ballots, ids: string[], q: Card) {
    return quiz.results(votes, ids, q.correctAnswer);
  },
};
