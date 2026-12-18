import "dotenv/config";
import { prisma } from "./database/prisma";
import { bot } from "./bot/bot";
import { RepricingWorker } from "./engine/worker";
import { loadCredentials } from "./config/credentials";

process.on("unhandledRejection", (reason: any) => {
  console.error("⚠️ [Unhandled Rejection]:", reason?.message || reason);
});

// Состояние процесса после uncaughtException недостоверно: логируем и выходим,
// Docker (restart: always) поднимет контейнер заново.
process.on("uncaughtException", (err: Error) => {
  console.error("❌ [Uncaught Exception]:", err.stack || err.message);
  process.exit(1);
});

async function bootstrap() {
  console.log("🚀 Запуск P2P-репрайсинга...");

  try {
    const count = await prisma.adRule.count({ where: { isActive: true } });
    console.log(`✅ SQLite база подключена (активных правил: ${count})`);
  } catch (err: any) {
    console.error("❌ Ошибка подключения БД:", err.message);
    process.exit(1);
  }

  try {
    await loadCredentials();
  } catch (err: any) {
    console.error(
      "❌ Не удалось загрузить API-ключи из БД (если таблицы ещё нет — выполните `npm run db:push`):",
      err.message,
    );
    process.exit(1);
  }

  const worker = new RepricingWorker();
  worker.start(15000);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`🛑 ${signal}: останавливаем бота...`);
    worker.stop();
    try {
      await bot.stop();
    } catch {}
    await prisma.$disconnect().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  bot.catch((err) => {
    console.error("❌ Ошибка в Telegram-боте:", err.message);
  });

  await bot.start({
    onStart: (botInfo) => {
      console.log(`✅ Бот @${botInfo.username} онлайн и слушает команды`);
    },
  });
}

bootstrap();
