import { DatabaseSync, backup } from "node:sqlite";
import { mkdirSync, chmodSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
const file = process.env.DB_FILE || "data/game.sqlite";
const dir = process.argv[2] || "data/backups";
mkdirSync(dir, { recursive: true, mode: 0o700 });
const target = resolve(
  dir,
  new Date().toISOString().replaceAll(":", "-") +
    "-" +
    randomUUID() +
    ".sqlite",
);
const source = new DatabaseSync(file, { readOnly: true });
try {
  await backup(source, target);
  chmodSync(target, 0o600);
  const copy = new DatabaseSync(target, { readOnly: true });
  try {
    if (copy.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok")
      throw Error("Повреждённая копия");
    for (const row of copy.prepare("SELECT state FROM room").all())
      JSON.parse(String(row.state));
  } finally {
    copy.close();
  }
  console.log(target);
} finally {
  source.close();
}
