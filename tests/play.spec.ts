import { readFileSync } from "node:fs";
const rounds = JSON.parse(readFileSync("questions.json", "utf8")).length;
import { test, expect, webkit } from "@playwright/test";
test("13 игроков, ведущий и экран", async ({ browser, page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  const screen = await browser.newPage({
    viewport: { width: 1280, height: 720 },
  });
  await screen.addInitScript(() =>
    Object.defineProperty(window, "speechSynthesis", { value: undefined }),
  );
  await screen.goto("/screen");
  await page.goto("/admin");
  await page.getByPlaceholder("Пароль").fill("test-only");
  await page.getByText("Войти", { exact: true }).click();
  const names = [
    "Арина",
    "Игорь",
    "Полина",
    "Максим",
    "Мария",
    "Вера",
    "Виктор",
    "Саша",
    "Богдан",
    "Лиза",
    "Миша",
    "Евгений",
    "Константин Длинный",
  ];
  const safari = await webkit.launch();
  try {
    const users = await Promise.all(
      Array.from({ length: 13 }, async (_, i) => {
        const p = await (i === 0 ? safari : browser).newPage({
          baseURL,
          viewport: { width: 390, height: 844 },
        });
        await p.goto("/");
        await p.getByPlaceholder("Ваше имя").fill(names[i]);
        if (i === 0) await p.screenshot({ path: "test-results/mobile.png" });
        await p.getByText("Войти в игру").click();
        await p.getByText("Готово", { exact: true }).click();
        return p;
      }),
    );
    await page.getByText("Начать игру").click();
    await Promise.all(
      users
        .slice(0, 10)
        .map((p, i) =>
          p.getByRole("button", { name: names[i % 2], exact: true }).click(),
        ),
    );
    await expect(screen.getByText("Проголосовали 10 из 13")).toBeVisible();
    await users[0].reload();
    await expect(users[0].getByText("Голос принят")).toBeVisible();
    const replacement = await browser.newPage();
    await replacement.goto("/");
    await replacement.getByPlaceholder("Ваше имя").fill("игорь");
    await replacement.getByText("Войти в игру").click();
    await expect(replacement.getByRole("alert")).toContainText("занято");
    await users[1].close();
    await expect(
      page
        .locator(".row")
        .filter({ has: page.getByText(names[1], { exact: true }) })
        .getByText("Нет связи"),
    ).toBeVisible();
    await replacement.getByText("Войти в игру").click();
    await expect(replacement.getByText("Голос принят")).toBeVisible();
    users[1] = replacement;
    await page.context().setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.getByRole("status")).toContainText("Восстанавливаем");
    await page.context().setOffline(false);
    await expect(page.getByText("Раскрыть результаты")).toBeEnabled();
    await expect(page.getByRole("status")).toHaveCount(0);
    await page.getByText("Раскрыть результаты").click();
    await expect(screen.locator(".gold")).toHaveCount(2);
    await expect(users[10].getByText("Вы получили 0 баллов")).toBeVisible();
    await page.getByText("Рейтинг на экране").click();
    await expect(screen.getByText("Рейтинг", { exact: true })).toBeVisible();
    await page.getByText("Следующий вопрос").click();
    await expect(screen.getByText("Вопрос 2 из " + rounds)).toBeVisible();
    for (const i of [0, 1, 2])
      await users[i]
        .getByRole("button", { name: names[0], exact: true })
        .click();
    await expect(screen.getByText("Проголосовали 3 из 13")).toBeVisible();
    await page.getByText("Раскрыть результаты").click();
    await page.getByText("Следующий вопрос").click();
    for (const i of [0, 1])
      await users[i]
        .getByRole("button", { name: names[1], exact: true })
        .click();
    await expect(screen.getByText("Проголосовали 2 из 13")).toBeVisible();
    await page.getByText("Раскрыть результаты").click();
    page.on("dialog", (d) => d.accept());
    await page.getByText("Завершить игру").click();
    await expect(screen.getByText("Итоговый рейтинг")).toBeVisible();
    await page.getByText("Завершить программу").click();
    for (const surface of [page, screen, users[0]]) {
      await expect(surface.locator(".tier1 strong")).toHaveCount(2);
      expect(
        (await surface.locator(".tier1 strong").allTextContents()).sort(),
      ).toEqual([names[0], names[1]]);
      await expect(surface.locator(".tier3 strong")).toHaveText(names[2]);
      await expect(surface.locator(".tier2")).toHaveCount(0);
      await expect(surface.locator(".runner b").first()).toHaveText("4.");
      expect(
        await surface.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    await screen.screenshot({
      path: "test-results/podium.png",
      animations: "disabled",
      fullPage: true,
    });
    expect(
      await screen.evaluate(() => document.documentElement.scrollHeight),
    ).toBeLessThanOrEqual(720);
    await page.getByText("Новый вечер").click();
    await expect(users[0].getByText("Готово", { exact: true })).toBeVisible();
    const desktop = await browser.newPage();
    await desktop.goto("/");
    await desktop.getByPlaceholder("Ваше имя").waitFor();
    await desktop.evaluate(() => document.fonts.ready);
    await desktop.screenshot({ path: "test-results/desktop.png" });
  } finally {
    await safari.close();
  }
});
