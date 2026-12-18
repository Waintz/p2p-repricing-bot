import dotenv from "dotenv";
dotenv.config();

export const ENV = {
  BOT_TOKEN: process.env.BOT_TOKEN || "",
  ADMIN_TG_ID: Number(process.env.ADMIN_TG_ID || 0),
  BYBIT_API_KEY: process.env.BYBIT_API_KEY || "",
  BYBIT_API_SECRET: process.env.BYBIT_API_SECRET || "",
  BINANCE_API_KEY: process.env.BINANCE_API_KEY || "",
  BINANCE_API_SECRET: process.env.BINANCE_API_SECRET || "",
  OKX_API_KEY: process.env.OKX_API_KEY || "",
  OKX_API_SECRET: process.env.OKX_API_SECRET || "",
  OKX_PASSPHRASE: process.env.OKX_PASSPHRASE || "",
  // Секрет для шифрования API-ключей в БД (AES-256-GCM). Без него ключи хранятся открытым текстом.
  CREDENTIALS_SECRET: process.env.CREDENTIALS_SECRET || "",
  // Сколько объявлений на одной цене считаем "полкой" потолка органической выдачи Bybit
  BYBIT_CEILING_CLUSTER: Math.max(1, Math.floor(Number(process.env.BYBIT_CEILING_CLUSTER)) || 3),
};

if (!ENV.BOT_TOKEN || ENV.BOT_TOKEN === "YOUR_TELEGRAM_BOT_TOKEN") {
  console.warn("⚠️ ВНИМАНИЕ: Укажи реальный BOT_TOKEN в файле .env!");
}
