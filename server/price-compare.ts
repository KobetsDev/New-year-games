import { z } from "zod";
import { readFileSync, existsSync } from "node:fs";
import { quizOptions } from "./quiz.ts";
import type { Ballots } from "./majority.ts";

export const privateKey = z.enum(["rent", "donation"]);
export type Personal = Partial<
  Record<z.infer<typeof privateKey>, { price: number; period?: string } | null>
>;
const option = z
  .object({
    id: z.enum(["a", "b"]),
    title: z.string().trim().min(1),
    detail: z.string().default(""),
    image: z
      .string()
      .regex(/^\/images\/price-compare\/[\w-]+\.webp$/)
      .refine((path) => existsSync("public" + path)),
    price: z.int().nonnegative().nullable(),
    input: privateKey.optional(),
  })
  .refine((x) => x.price !== null || !!x.input);
export const pair = z
  .object({ id: z.string().min(1), options: z.tuple([option, option]) })
  .refine(({ options: [a, b] }) => a.id !== b.id && a.price !== b.price);
const config = z
  .object({
    id: z.literal("price-compare"),
    title: z.string().min(1),
    questions: z
      .array(pair)
      .min(1)
      .refine((q) => new Set(q.map((c) => c.id)).size === q.length),
  })
  .parse(JSON.parse(readFileSync("price-compare.json", "utf8")));
type Item = Omit<z.infer<typeof option>, "price" | "input"> & { price: number };
export type Pair = { id: string; options: Item[]; rentBase?: number };
const rentSteps = [10_000, 100_000, 1_000_000];
const raise = rentSteps.reduce((sum, step) => sum + step, 0);
const quiz = quizOptions({ a: "A", b: "B" });
export function costResult({ rentBase, options: [left, right] }: Pair) {
  const correctAnswer = left.price > right.price ? left.id : right.id;
  return {
    ...(rentBase
      ? {
          rentBase,
          rentSteps:
            left.price === rentBase + raise ? rentSteps : [1000, 1000, 1000],
        }
      : {}),
    correctAnswer,
    difference: Math.abs(left.price - right.price),
    prices: Object.fromEntries([left, right].map((p) => [p.id, p.price])),
  };
}
export const compare = {
  title: config.title,
  enabled(key: z.infer<typeof privateKey>, personal: Personal) {
    if (personal[key] !== undefined) return personal[key] !== null;
    return config.questions.some((q) =>
      q.options.some((o) => o.input === key && o.price !== null),
    );
  },
  deck(personal: Personal) {
    const deck: Pair[] = [];
    for (const q of config.questions) {
      const items: Item[] = [];
      for (const { input, price, ...meta } of q.options) {
        const value = input ? personal[input] : undefined;
        const amount = value === null ? null : (value?.price ?? price);
        if (amount === null) continue;
        items.push({
          ...meta,
          price: amount,
          detail: value?.period || meta.detail,
        });
      }
      if (items.length !== 2) continue;
      const indexed = q.id === "price-001" && items[0].price === 45000;
      if (indexed) items[0].price += raise;
      if (items[0].price === items[1].price)
        throw Error(
          "Цены совпадают. Укажите другую стоимость или отключите пару.",
        );
      deck.push({
        id: q.id,
        options: items,
        ...(indexed ? { rentBase: 45000 } : {}),
      });
    }
    if (!deck.length) throw Error("Нет доступных сравнений");
    return deck;
  },
  options(q: Pair) {
    return q.options.map(({ id, title: name, image, detail }) => ({
      id,
      name,
      image,
      detail,
    }));
  },
  vote: quiz.vote,
  tally(votes: Ballots, ids: string[], q: Pair) {
    return quiz.results(
      votes,
      ids,
      costResult(q).correctAnswer,
      q.options.map((x) => x.id),
    );
  },
};
