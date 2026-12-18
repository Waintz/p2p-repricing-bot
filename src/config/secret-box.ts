import crypto from "crypto";

const PREFIX = "enc:v1:";

function deriveKey(secret: string): Buffer {
  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

/**
 * Шифрование строки AES-256-GCM. Без секрета возвращает значение как есть
 * (ключи хранятся открытым текстом - см. предупреждение в credentials.ts).
 */
export function encryptSecret(plain: string, secret: string): string {
  if (!secret) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey(secret), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + [iv, tag, ct].map((b) => b.toString("base64")).join(":");
}

/**
 * Расшифровка. Бросает ошибку, если значение зашифровано, а секрет не тот/не задан
 * или данные повреждены. Открытый текст (без префикса) возвращается как есть.
 */
export function decryptSecret(stored: string, secret: string): string {
  if (!stored.startsWith(PREFIX)) return stored;
  if (!secret) throw new Error("значение зашифровано, а CREDENTIALS_SECRET не задан");

  const parts = stored.slice(PREFIX.length).split(":");
  if (parts.length !== 3) throw new Error("повреждённый формат зашифрованного значения");

  const [iv, tag, ct] = parts.map((p) => Buffer.from(p, "base64"));
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", deriveKey(secret), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  } catch {
    throw new Error("не удалось расшифровать (неверный CREDENTIALS_SECRET или данные повреждены)");
  }
}

/** Безопасное отображение ключа: первые и последние 4 символа. */
export function maskKey(key: string): string {
  if (!key) return "—";
  if (key.length <= 10) return "•".repeat(key.length);
  return `${key.slice(0, 4)}…${key.slice(-4)}`;
}
