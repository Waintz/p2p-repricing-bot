import { prisma } from "../database/prisma";
import { ENV } from "./env";
import { decryptSecret, encryptSecret } from "./secret-box";
import { EXCHANGES, ExchangeType } from "./constants";

export interface Credentials {
  apiKey: string;
  apiSecret: string;
  passphrase: string;
}

const EMPTY: Credentials = { apiKey: "", apiSecret: "", passphrase: "" };
const cache = new Map<string, Credentials>();

function fromEnv(exchange: string): Credentials {
  switch (exchange) {
    case "BYBIT":
      return { apiKey: ENV.BYBIT_API_KEY, apiSecret: ENV.BYBIT_API_SECRET, passphrase: "" };
    case "BINANCE":
      return { apiKey: ENV.BINANCE_API_KEY, apiSecret: ENV.BINANCE_API_SECRET, passphrase: "" };
    case "OKX":
      return { apiKey: ENV.OKX_API_KEY, apiSecret: ENV.OKX_API_SECRET, passphrase: ENV.OKX_PASSPHRASE };
    default:
      return EMPTY;
  }
}

export function isComplete(exchange: string, c: Credentials): boolean {
  if (!c.apiKey || !c.apiSecret) return false;
  return exchange === "OKX" ? !!c.passphrase : true;
}

/**
 * Синхронный доступ для адаптеров (подпись запросов синхронная).
 * Приоритет: ключи из БД (кэш), иначе переменные окружения.
 */
export function getCredentials(exchange: string): Credentials {
  return cache.get(exchange) ?? fromEnv(exchange);
}

export function credentialSource(exchange: string): "db" | "env" | "none" {
  if (cache.has(exchange)) return "db";
  return isComplete(exchange, fromEnv(exchange)) ? "env" : "none";
}

/** Загружает ключи из БД в кэш. Вызывать при старте и не требуется после save/delete. */
export async function loadCredentials(): Promise<void> {
  const rows = await prisma.apiCredential.findMany();
  cache.clear();
  for (const row of rows) {
    try {
      cache.set(row.exchange, {
        apiKey: decryptSecret(row.apiKey, ENV.CREDENTIALS_SECRET),
        apiSecret: decryptSecret(row.apiSecret, ENV.CREDENTIALS_SECRET),
        passphrase: decryptSecret(row.passphrase, ENV.CREDENTIALS_SECRET),
      });
    } catch (err: any) {
      console.error(`❌ [Credentials] ${row.exchange}: ${err.message}. Ключи из БД пропущены.`);
    }
  }
  if (!ENV.CREDENTIALS_SECRET && rows.length > 0) {
    console.warn("⚠️ [Credentials] CREDENTIALS_SECRET не задан: ключи в БД хранятся открытым текстом.");
  }
  console.log(`🔑 Ключи из БД: ${cache.size} из ${EXCHANGES.length} бирж`);
}

export async function saveCredentials(exchange: ExchangeType, creds: Credentials): Promise<void> {
  if (!EXCHANGES.includes(exchange)) throw new Error(`Неизвестная биржа: ${exchange}`);
  if (!isComplete(exchange, creds)) throw new Error("Заполнены не все поля ключа");

  const enc = (v: string) => encryptSecret(v, ENV.CREDENTIALS_SECRET);
  const data = {
    apiKey: enc(creds.apiKey),
    apiSecret: enc(creds.apiSecret),
    passphrase: creds.passphrase ? enc(creds.passphrase) : "",
  };
  await prisma.apiCredential.upsert({
    where: { exchange },
    update: data,
    create: { exchange, ...data },
  });
  cache.set(exchange, { ...creds });
}

export async function deleteCredentials(exchange: ExchangeType): Promise<void> {
  await prisma.apiCredential.deleteMany({ where: { exchange } });
  cache.delete(exchange);
}
