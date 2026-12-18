import { Bot, InlineKeyboard } from "grammy";
import type { BotContext } from "./bot";
import { ENV } from "../config/env";
import { EXCHANGES, ExchangeType } from "../config/constants";
import {
  credentialSource,
  deleteCredentials,
  getCredentials,
  saveCredentials,
} from "../config/credentials";
import { maskKey } from "../config/secret-box";
import { getPublicIp } from "../utils/server-ip";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const isExchange = (v: string): v is ExchangeType =>
  (EXCHANGES as readonly string[]).includes(v);

async function render(ctx: BotContext, text: string, kb: InlineKeyboard) {
  if (ctx.callbackQuery) {
    await ctx
      .editMessageText(text, { parse_mode: "HTML", reply_markup: kb })
      .catch(() => {});
  } else {
    await ctx.reply(text, { parse_mode: "HTML", reply_markup: kb });
  }
}

/**
 * Управление ключами возможно только когда задан ADMIN_TG_ID: иначе бот открыт
 * для любого пользователя Telegram, и ему нельзя доверять секреты.
 */
async function ensureAdmin(ctx: BotContext): Promise<boolean> {
  if (ENV.ADMIN_TG_ID) return true;
  const msg =
    "⛔ Управление ключами отключено: задайте ADMIN_TG_ID в .env, иначе бот доступен всем.";
  if (ctx.callbackQuery) {
    await ctx.answerCallbackQuery({ text: msg, show_alert: true });
  } else {
    await ctx.reply(msg);
  }
  return false;
}

const SOURCE_LABEL = {
  db: "✅ БД",
  env: "⚠️ из .env",
  none: "❌ не задан",
} as const;

async function showKeysMenu(ctx: BotContext) {
  ctx.session.awaitingKeys = undefined;
  const lines = EXCHANGES.map((ex) => {
    const src = credentialSource(ex);
    const key = src === "none" ? "" : ` (<code>${esc(maskKey(getCredentials(ex).apiKey))}</code>)`;
    return `• <b>${ex}</b> — ${SOURCE_LABEL[src]}${key}`;
  });

  let text = `🔑 <b>API ключи бирж</b>\n\n${lines.join("\n")}`;
  if (!ENV.CREDENTIALS_SECRET) {
    text +=
      "\n\n⚠️ <i>CREDENTIALS_SECRET не задан: ключи в БД хранятся без шифрования.</i>";
  }

  const kb = new InlineKeyboard();
  for (const ex of EXCHANGES) kb.text(`🔑 ${ex}`, `key_ex:${ex}`).row();
  kb.text("🌐 IP сервера", "server_ip").row();
  kb.text("◀️ Назад", "main_menu");
  await render(ctx, text, kb);
}

async function showKeyCard(ctx: BotContext, ex: ExchangeType) {
  ctx.session.awaitingKeys = undefined;
  const src = credentialSource(ex);
  const c = getCredentials(ex);

  let text = `🔑 <b>${ex}</b>\n\nСтатус: ${SOURCE_LABEL[src]}`;
  if (src !== "none") {
    text += `\nAPI Key: <code>${esc(maskKey(c.apiKey))}</code>`;
    text += `\nSecret: <code>••••••••</code>`;
    if (ex === "OKX") text += `\nPassphrase: <code>••••••••</code>`;
  }
  if (src === "env") {
    text +=
      "\n\n<i>Ключи сейчас берутся из .env. Задайте их здесь — ключи из БД имеют приоритет.</i>";
  }

  const kb = new InlineKeyboard().text(
    src === "none" ? "➕ Задать ключи" : "✏️ Заменить ключи",
    `key_set:${ex}`,
  );
  if (src === "db") kb.row().text("🗑 Удалить из БД", `key_del:${ex}`);
  kb.row().text("◀️ Назад", "keys_menu");
  await render(ctx, text, kb);
}

async function showServerIp(ctx: BotContext) {
  const kb = new InlineKeyboard()
    .text("🔄 Обновить", "server_ip")
    .row()
    .text("◀️ Назад", "keys_menu");

  if (ctx.callbackQuery) {
    await ctx.editMessageText("⏳ Определяю IP сервера…").catch(() => {});
  }
  try {
    const ip = await getPublicIp();
    await render(
      ctx,
      `🌐 <b>IP сервера</b>\n\n<code>${esc(ip)}</code>\n\nДобавьте этот адрес в белый список (IP whitelist) API-ключа на бирже. ` +
        ``,
      kb,
    );
  } catch (err: any) {
    await render(ctx, `❌ ${esc(err.message)}`, kb);
  }
}

const PROMPTS = {
  KEY: (ex: string) =>
    `🔑 <b>${ex}</b>: отправьте <b>API Key</b> одним сообщением.\n\n` +
    `Сообщение с ключом бот удалит из чата. Рекомендуем ключ только с правами на P2P и привязкой к IP сервера.`,
  SECRET: (ex: string) => `🔐 <b>${ex}</b>: теперь отправьте <b>API Secret</b>.`,
  PASSPHRASE: (ex: string) => `🔏 <b>${ex}</b>: отправьте <b>Passphrase</b> API-ключа.`,
};

export function registerCredentialHandlers(bot: Bot<BotContext>) {
  bot.command("ip", async (ctx) => {
    if (!(await ensureAdmin(ctx))) return;
    await showServerIp(ctx);
  });

  bot.command("keys", async (ctx) => {
    if (!(await ensureAdmin(ctx))) return;
    await showKeysMenu(ctx);
  });

  bot.callbackQuery("keys_menu", async (ctx) => {
    if (!(await ensureAdmin(ctx))) return;
    await ctx.answerCallbackQuery();
    await showKeysMenu(ctx);
  });

  bot.callbackQuery("server_ip", async (ctx) => {
    if (!(await ensureAdmin(ctx))) return;
    await ctx.answerCallbackQuery();
    await showServerIp(ctx);
  });

  bot.callbackQuery(/^key_ex:(.+)$/, async (ctx) => {
    if (!(await ensureAdmin(ctx))) return;
    const ex = ctx.match[1];
    if (!isExchange(ex)) return ctx.answerCallbackQuery("Неизвестная биржа");
    await ctx.answerCallbackQuery();
    await showKeyCard(ctx, ex);
  });

  bot.callbackQuery(/^key_set:(.+)$/, async (ctx) => {
    if (!(await ensureAdmin(ctx))) return;
    const ex = ctx.match[1];
    if (!isExchange(ex)) return ctx.answerCallbackQuery("Неизвестная биржа");
    await ctx.answerCallbackQuery();
    ctx.session.awaitingInput = undefined;
    ctx.session.awaitingKeys = { exchange: ex, step: "KEY" };
    await render(
      ctx,
      PROMPTS.KEY(ex),
      new InlineKeyboard().text("❌ Отмена", `key_ex:${ex}`),
    );
  });

  bot.callbackQuery(/^key_del:(.+)$/, async (ctx) => {
    if (!(await ensureAdmin(ctx))) return;
    const ex = ctx.match[1];
    if (!isExchange(ex)) return ctx.answerCallbackQuery("Неизвестная биржа");
    await ctx.answerCallbackQuery();
    await render(
      ctx,
      `🗑 Удалить ключи <b>${ex}</b> из БД?\n\nБот перестанет работать с этой биржей (или вернётся к ключам из .env, если они там заданы).`,
      new InlineKeyboard()
        .text("✅ Да, удалить", `key_del_yes:${ex}`)
        .text("❌ Отмена", `key_ex:${ex}`),
    );
  });

  bot.callbackQuery(/^key_del_yes:(.+)$/, async (ctx) => {
    if (!(await ensureAdmin(ctx))) return;
    const ex = ctx.match[1];
    if (!isExchange(ex)) return ctx.answerCallbackQuery("Неизвестная биржа");
    await deleteCredentials(ex);
    await ctx.answerCallbackQuery("🗑 Ключи удалены");
    await showKeyCard(ctx, ex);
  });
}

/**
 * Обрабатывает текстовые сообщения мастера ввода ключей.
 * Возвращает true, если сообщение было частью этого сценария.
 */
export async function handleCredentialText(ctx: BotContext): Promise<boolean> {
  const state = ctx.session.awaitingKeys;
  if (!state || !ctx.message?.text) return false;
  if (!(await ensureAdmin(ctx))) {
    ctx.session.awaitingKeys = undefined;
    return true;
  }

  const raw = ctx.message.text.trim();
  // Секрет не должен оставаться в истории чата
  await ctx.deleteMessage().catch(() => {});

  const { exchange, step } = state;
  const validToken = /^\S{8,256}$/.test(raw);
  const validPass = raw.length >= 1 && raw.length <= 128;

  if (step === "PASSPHRASE" ? !validPass : !validToken) {
    await ctx.reply(
      step === "PASSPHRASE"
        ? "❌ Passphrase пустой или слишком длинный. Отправьте ещё раз."
        : "❌ Значение выглядит неверно (8–256 символов, без пробелов). Отправьте ещё раз.",
    );
    return true;
  }

  if (step === "KEY") {
    ctx.session.awaitingKeys = { exchange, step: "SECRET", apiKey: raw };
    await ctx.reply(PROMPTS.SECRET(exchange), { parse_mode: "HTML" });
    return true;
  }

  if (step === "SECRET") {
    if (exchange === "OKX") {
      ctx.session.awaitingKeys = { ...state, step: "PASSPHRASE", apiSecret: raw };
      await ctx.reply(PROMPTS.PASSPHRASE(exchange), { parse_mode: "HTML" });
      return true;
    }
    return finish(ctx, exchange, state.apiKey ?? "", raw, "");
  }

  return finish(ctx, exchange, state.apiKey ?? "", state.apiSecret ?? "", raw);
}

async function finish(
  ctx: BotContext,
  exchange: ExchangeType,
  apiKey: string,
  apiSecret: string,
  passphrase: string,
): Promise<boolean> {
  try {
    await saveCredentials(exchange, { apiKey, apiSecret, passphrase });
    ctx.session.awaitingKeys = undefined;
    await ctx.reply(`✅ Ключи ${exchange} сохранены и уже применяются.`);
    await showKeyCard(ctx, exchange);
  } catch (err: any) {
    ctx.session.awaitingKeys = undefined;
    await ctx.reply(`❌ Не удалось сохранить ключи: ${esc(err.message)}`, {
      parse_mode: "HTML",
    });
  }
  return true;
}
