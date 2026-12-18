import { test } from "node:test";
import assert from "node:assert/strict";
import { decryptSecret, encryptSecret, maskKey } from "./secret-box";

test("шифрование туда-обратно возвращает исходное значение", () => {
  const enc = encryptSecret("my-api-secret-123", "master");
  assert.ok(enc.startsWith("enc:v1:"));
  assert.ok(!enc.includes("my-api-secret-123"));
  assert.equal(decryptSecret(enc, "master"), "my-api-secret-123");
});

test("одно и то же значение шифруется по-разному (случайный IV)", () => {
  assert.notEqual(encryptSecret("x".repeat(20), "m"), encryptSecret("x".repeat(20), "m"));
});

test("неверный секрет не расшифровывает", () => {
  const enc = encryptSecret("value-value", "right");
  assert.throws(() => decryptSecret(enc, "wrong"), /не удалось расшифровать/);
});

test("подмена шифртекста обнаруживается (GCM-тег)", () => {
  const enc = encryptSecret("value-value", "m");
  const parts = enc.split(":");
  const ct = Buffer.from(parts[4], "base64");
  ct[0] ^= 0xff;
  parts[4] = ct.toString("base64");
  assert.throws(() => decryptSecret(parts.join(":"), "m"));
});

test("зашифрованное значение без секрета -> понятная ошибка", () => {
  const enc = encryptSecret("value-value", "m");
  assert.throws(() => decryptSecret(enc, ""), /CREDENTIALS_SECRET не задан/);
});

test("без секрета значение хранится как есть и читается как есть", () => {
  assert.equal(encryptSecret("plain-value", ""), "plain-value");
  assert.equal(decryptSecret("plain-value", "anything"), "plain-value");
  assert.equal(decryptSecret("", "anything"), "");
});

test("повреждённый формат -> ошибка, а не падение", () => {
  assert.throws(() => decryptSecret("enc:v1:onlyone", "m"), /формат/);
});

test("maskKey не раскрывает середину ключа", () => {
  assert.equal(maskKey("ABCD1234EFGH5678"), "ABCD…5678");
  assert.equal(maskKey("short"), "•••••");
  assert.equal(maskKey(""), "—");
  assert.ok(!maskKey("ABCD1234EFGH5678").includes("1234EFGH"));
});
