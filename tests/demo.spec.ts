import { readFileSync } from "node:fs";
const questions: string[] = JSON.parse(readFileSync("questions.json", "utf8"));
const rounds = questions.length;
const clips: Record<string, string[]> = JSON.parse(
  readFileSync("server/recordings.json", "utf8"),
);
import { bans } from "../server/bans.ts";
const deckSize = bans.deck().length;
const fictionCount = bans
  .deck()
  .filter((q) => q.correctAnswer === "fiction").length;
import { test, expect } from "@playwright/test";
test("Три игры, перерыв, поздний вход, повтор и финал в демо", async ({
  page,
  browser,
}) => {
  await page.goto("/admin");
  await page.getByPlaceholder("Пароль").fill("test-only");
  await page.getByText("Войти", { exact: true }).click();
  await page.getByText("Демо с 10 ботами").waitFor();
  const before = await page.locator("h2").first().innerText();
  await page.getByText("Демо с 10 ботами").click();
  await expect(page.getByLabel("Бот", { exact: true })).toHaveCount(10);
  await expect(page.getByText("Начать игру")).toBeDisabled();
  const popup = page.waitForEvent("popup");
  await page.getByText("Открыть участника").click();
  const player = await popup;
  await player.getByPlaceholder("Ваше имя").fill("Тест");
  await player.getByText("Войти в игру").click();
  await player.getByText("Готово", { exact: true }).click();
  const screen = await page.context().newPage();
  await screen.addInitScript(() => {
    const hits = new Set<HTMLAudioElement>();
    document.addEventListener(
      "playing",
      (event) => {
        const audio = event.target;
        if (
          audio instanceof HTMLAudioElement &&
          audio.src.includes("/audio/questions/")
        ) {
          document.body.dataset.clip = new URL(audio.src).pathname
            .split("/")
            .pop();
          if (document.body.dataset.clip === "bam.mp3") {
            hits.add(audio);
            document.body.dataset.hitPlayers = String(hits.size);
            document.body.dataset.bams = String(
              Number(document.body.dataset.bams || 0) + 1,
            );
          }
          document.body.dataset.plays = String(
            Number(document.body.dataset.plays || 0) + 1,
          );
        }
      },
      true,
    );
    const synth = new EventTarget();
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class {
        constructor(public text: string) {}
      },
    });
    Object.defineProperty(window, "speechSynthesis", {
      value: Object.assign(synth, {
        getVoices: () => [
          { lang: "en-US" },
          { lang: "ru-RU", localService: true },
        ],
        speak: (line: SpeechSynthesisUtterance) => {
          document.body.dataset.speech = line.text;
          document.body.dataset.lang = line.lang;
          document.body.dataset.played = String(
            Number(document.body.dataset.played || 0) + 1,
          );
        },
        cancel: () => {
          delete document.body.dataset.speech;
        },
      }),
    });
  });
  await screen.goto("/screen?demo=1");
  await screen.getByText("Включить озвучку").click();
  await page.getByText("Начать игру").click();
  for (let i = 1; i <= rounds; i++) {
    await expect(
      screen.getByText("Вопрос " + i + " из " + rounds),
    ).toBeVisible();
    const text = questions[i - 1];
    const takes = clips[text];
    const body = screen.locator("body");
    if (takes) {
      const occurrence = questions
        .slice(0, i - 1)
        .filter((q) => q === text).length;
      await expect(body).toHaveAttribute(
        "data-clip",
        takes[occurrence % takes.length],
      );
      await expect(body).not.toHaveAttribute("data-speech");
      if (i === 1) {
        await screen.getByText("Повторить вопрос").click();
        await expect(body).toHaveAttribute("data-plays", "2");
      }
    } else {
      await expect(body).toHaveAttribute("data-speech", text);
    }
    const anonymous = (await screen.locator("h1").innerText()).includes(
      "анонимный",
    );
    await player.getByRole("button", { name: "Тест", exact: true }).click();
    if (i === 1) {
      await player.reload();
      await expect(player.getByText("Голос принят")).toBeVisible();
      await expect(screen.getByText("Проголосовали 11 из 11")).toBeVisible({
        timeout: 10000,
      });
    }
    await page.getByText("Раскрыть результаты").click();
    await expect(screen.locator("body")).not.toHaveAttribute("data-speech");
    await expect(screen.locator(".narration > audio")).toHaveJSProperty(
      "paused",
      true,
    );
    await expect(player.locator(".result").first()).toBeVisible();
    if (anonymous)
      await expect(
        screen.locator(".result small").filter({ hasText: "Тест" }).first(),
      ).toBeVisible();
    if (i === 1) {
      await page.getByText("Рейтинг на экране").click();
      await expect(screen.getByText("Рейтинг", { exact: true })).toBeVisible();
    }
    if (i < rounds)
      await page
        .getByRole("button", { name: "Следующий вопрос", exact: true })
        .click();
  }
  await page.getByText("Завершить игру").click();
  await expect(player.getByText("Итоговый рейтинг")).toBeVisible();
  page.on("dialog", (d) => d.accept());
  await page.getByText("Перерыв", { exact: true }).click();
  const late = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await late.goto("/?demo=1");
  await late.getByPlaceholder("Ваше имя").fill("Лада");
  await late.getByText("Войти в игру").click();
  await late.getByText("Готово", { exact: true }).click();
  await expect(late.locator(".own b")).toHaveText("0");
  await expect(screen.locator(".standings")).toBeVisible();
  await screen.screenshot({ path: "test-results/break.png" });
  await page.screenshot({ path: "test-results/program.png", fullPage: true });
  await page.locator(".module").nth(1).getByText("Запустить игру").click();
  const outsider = await browser.newPage();
  await outsider.goto("/?demo=1");
  await expect(
    outsider.getByText(/В перерыве здесь откроется вход/),
  ).toBeVisible();
  const seen = new Set();
  for (let i = 1; i <= deckSize; i++) {
    await expect(
      screen.getByText("Вопрос " + i + " из " + deckSize),
    ).toBeVisible();
    const text = await screen.locator("h1").innerText();
    seen.add(text);
    if (clips[text])
      await expect(screen.locator("body")).toHaveAttribute(
        "data-clip",
        clips[text][0],
      );
    else
      await expect(screen.locator("body")).toHaveAttribute("data-speech", text);
    await expect(late.locator(".answers button")).toHaveCount(3);
    await expect(late.locator(".explanation")).toHaveCount(0);
    if (i === 1) await late.screenshot({ path: "test-results/choices.png" });
    await late.getByRole("button", { name: "Выдумка" }).click();
    await player
      .getByRole("button", { name: "Запретили", exact: true })
      .click();
    if (i === 1) {
      await late.reload();
      await expect(late.getByText("Голос принят")).toBeVisible();
      await expect(screen.getByText("Проголосовали 12 из 12")).toBeVisible({
        timeout: 10000,
      });
    }
    await page.getByText("Раскрыть результаты").click();
    await expect(screen.locator(".explanation")).toBeVisible();
    await expect(late.locator(".result")).toHaveCount(3);
    await expect(late.locator(".result.gold")).toHaveCount(1);
    if (i === 1)
      await screen.screenshot({
        path: "test-results/answer.png",
        animations: "disabled",
        fullPage: true,
      });
    if (i < deckSize)
      await page
        .getByRole("button", { name: "Следующий вопрос", exact: true })
        .click();
  }
  expect(seen.size).toBe(deckSize);
  await page.getByText("Завершить игру").click();
  await expect(late.locator(".own b")).toHaveText(String(fictionCount));
  await page.getByText("Перерыв", { exact: true }).click();
  await expect(outsider.getByPlaceholder("Ваше имя")).toBeVisible();
  const prices = page.locator(".module").filter({ hasText: "Что дороже?" });
  await prices.locator(".settings summary").click();
  await expect(prices.getByText(/8 сравнений/)).toBeVisible();
  const skip = prices.getByRole("button", { name: "Пропустить пару" });
  await skip.last().click();
  await expect(skip).toHaveCount(1);
  await skip.click();
  await expect(skip).toHaveCount(0);
  await expect(prices.getByText(/6 сравнений/)).toBeVisible();
  await prices.getByLabel("Аренда у Игоря").fill("45000");
  await prices.getByLabel("Срок аренды").fill("за месяц");
  await prices.getByText("Добавить").first().click();
  await expect(prices.getByText(/7 сравнений/)).toBeVisible();
  await prices.getByLabel("Привет от Полины").fill("250");
  await prices.getByText("Добавить").click();
  await expect(prices.getByText(/8 сравнений/)).toBeVisible();
  await prices.getByText("Запустить игру").click();
  for (let i = 1; i <= 8; i++) {
    await expect(screen.getByText("Вопрос " + i + " из 8")).toBeVisible();
    await expect(screen.locator("body")).toHaveAttribute(
      "data-clip",
      "price-" + String(i).padStart(3, "0") + ".mp3",
    );
    await expect(late.locator(".priceCard")).toHaveCount(2);
    await expect(late.locator(".comparison")).not.toContainText("₽");
    await expect
      .poll(() =>
        screen
          .locator(".product img")
          .evaluateAll((images) =>
            images.every((x) => (x as HTMLImageElement).naturalWidth > 0),
          ),
      )
      .toBe(true);
    await expect(late.getByText("Подтвердить выбор")).toBeDisabled();
    await late.locator(".priceCard").first().click();
    await late.locator(".priceCard").last().click();
    if (i === 4) await late.screenshot({ path: "test-results/select.png" });
    await late.getByText("Подтвердить выбор").click();
    await expect(late.getByText(/Голос принят/)).toBeVisible();
    await player.locator(".priceCard").first().click();
    await player.getByText("Подтвердить выбор").click();
    await expect(player.getByText(/Голос принят/)).toBeVisible();
    if (i === 4) {
      await late.reload();
      await expect(late.getByText(/Голос принят/)).toBeVisible();
      await expect(screen.getByText("Проголосовали 12 из 12")).toBeVisible({
        timeout: 10000,
      });
    }
    // The 420 ms price steps can fall between Playwright's polling intervals.
    const history =
      i === 1
        ? await screen.evaluateHandle(() => {
            const prices: string[] = [];
            const observer = new MutationObserver(() => {
              const price = document
                .querySelector(".priceStats strong")
                ?.textContent?.replace(/\s+/g, " ")
                .trim();
              if (price && price !== prices.at(-1)) prices.push(price);
            });
            observer.observe(document.body, {
              childList: true,
              subtree: true,
              characterData: true,
            });
            return { prices, observer };
          })
        : null;
    await page.getByText("Раскрыть результаты").click();
    await expect(screen.locator(".priceStats strong")).toHaveCount(2);
    if (history) {
      await expect(screen.locator(".priceStats strong").first()).toHaveText(
        "1 155 000 ₽",
      );
      const amounts = await history.evaluate(({ prices, observer }) => {
        observer.disconnect();
        return prices;
      });
      await history.dispose();
      expect(amounts).toEqual([
        "45 000 ₽",
        "55 000 ₽",
        "155 000 ₽",
        "1 155 000 ₽",
      ]);
      await expect(
        screen.getByText("Индексация арендной платы", { exact: false }),
      ).toBeVisible();
      await expect(screen.locator(".delta strong")).toHaveText("1 099 000 ₽");
      await expect(screen.locator("body")).toHaveAttribute("data-bams", "3");
      await expect(screen.locator("body")).toHaveAttribute(
        "data-hit-players",
        "3",
      );
    }
    await expect(late.locator(".priceCard.winner")).toHaveCount(1);
    if (i === 4) {
      await expect(screen.locator(".delta strong")).toHaveText("27 100 ₽");
      await screen.screenshot({
        path: "test-results/prices.png",
        fullPage: true,
        animations: "disabled",
      });
      await late.screenshot({
        path: "test-results/phone.png",
        fullPage: true,
        animations: "disabled",
      });
    }
    if (i < 8)
      await page
        .getByRole("button", { name: "Следующий вопрос", exact: true })
        .click();
  }
  await page.getByText("Завершить игру").click();
  await expect(late.locator(".own b")).toHaveText(String(fictionCount + 6));
  await page.getByText("Перерыв", { exact: true }).click();
  await screen.screenshot({
    path: "test-results/standings.png",
    fullPage: true,
  });
  await prices.getByText("Перезапустить").click();
  await expect(late.locator("header")).toContainText(
    fictionCount + " за вечер",
  );
  await page.getByText("Раскрыть результаты").click();
  await page.getByText("Завершить игру").click();
  await page.getByText("Перерыв", { exact: true }).click();
  await page.locator(".module").nth(1).getByText("Перезапустить").click();
  await expect(late.locator("header")).toContainText("0 за вечер");
  await page.getByText("Раскрыть результаты").click();
  await page.getByText("Завершить игру").click();
  await page.getByText("Завершить программу").click();
  await expect(screen.getByText("Итоги вечера")).toBeVisible();
  await page.getByText("Новый вечер").click();
  await page.getByLabel("Удалить Лада").click();
  await late.close();
  await outsider.close();
  await expect(player.getByText("Готово", { exact: true })).toBeVisible();
  await expect(page.getByText("Готов", { exact: true })).toHaveCount(10);
  await page.getByText("Выйти из демо").click();
  await expect(page.locator("h2").first()).toHaveText(before);
  await expect(page.getByLabel("Бот", { exact: true })).toHaveCount(0);
});
