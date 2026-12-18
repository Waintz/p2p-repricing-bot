import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateNewPrice, MarketOrder, RuleConfig } from "./math";

const ord = (
  nickName: string,
  price: number,
  extra: Partial<MarketOrder> = {},
): MarketOrder => ({
  orderId: `${nickName}-${price}`,
  nickName,
  price,
  payTime: 15,
  ...extra,
});

const rule = (over: Partial<RuleConfig> = {}): RuleConfig => ({
  side: "SELL",
  step: 0.01,
  minPrice: 45,
  maxPrice: 50,
  currentPrice: null,
  allowedPayTimes: [15, 30],
  matchAllCompetitors: false,
  competitors: [{ nickname: "rival", isEnabled: true }],
  ...over,
});

test("SELL: перебиваем конкурента на шаг ниже", () => {
  const r = calculateNewPrice([ord("rival", 47.5)], rule());
  assert.equal(r.targetPrice, 47.49);
  assert.equal(r.matchedCompetitor?.nickName, "rival");
});

test("BUY: перебиваем конкурента на шаг выше", () => {
  const r = calculateNewPrice(
    [ord("rival", 47.5)],
    rule({ side: "BUY" }),
  );
  assert.equal(r.targetPrice, 47.51);
});

test("берём самого агрессивного конкурента из нескольких (SELL -> самая низкая цель)", () => {
  const r = calculateNewPrice(
    [ord("a", 48), ord("b", 47), ord("c", 49)],
    rule({
      competitors: ["a", "b", "c"].map((nickname) => ({
        nickname,
        isEnabled: true,
      })),
    }),
  );
  assert.equal(r.targetPrice, 46.99);
});

test("персональный шаг конкурента перекрывает шаг правила", () => {
  const r = calculateNewPrice(
    [ord("rival", 47.5)],
    rule({ competitors: [{ nickname: "rival", isEnabled: true, step: 0.05 }] }),
  );
  assert.equal(r.targetPrice, 47.45);
  assert.equal(r.matchedCompetitor?.stepUsed, 0.05);
});

test("шаг 0 у конкурента уважается (не подменяется шагом правила)", () => {
  const r = calculateNewPrice(
    [ord("rival", 47.5)],
    rule({ competitors: [{ nickname: "rival", isEnabled: true, step: 0 }] }),
  );
  assert.equal(r.targetPrice, 47.5);
});

test("ники сравниваются без учёта регистра, пробелов и невидимых символов", () => {
  const r = calculateNewPrice(
    [ord("  Ri\u200Bval ", 47.5)],
    rule({ competitors: [{ nickname: "RIVAL", isEnabled: true }] }),
  );
  assert.equal(r.targetPrice, 47.49);
});

test("посторонние ники игнорируются, если matchAll выключен", () => {
  const r = calculateNewPrice([ord("stranger", 46)], rule());
  assert.equal(r.matchedCompetitor, undefined);
  assert.match(r.reason, /не найдены/);
});

test("matchAllCompetitors: учитываем всех в стакане", () => {
  const r = calculateNewPrice(
    [ord("x", 46), ord("y", 48)],
    rule({ matchAllCompetitors: true, competitors: [] }),
  );
  assert.equal(r.targetPrice, 45.99);
});

test("выключенный конкурент не учитывается", () => {
  const r = calculateNewPrice(
    [ord("rival", 47.5)],
    rule({ competitors: [{ nickname: "rival", isEnabled: false }] }),
  );
  assert.match(r.reason, /Нет активных конкурентов/);
  assert.equal(r.targetPrice, 50); // SELL без конкурентов -> maxPrice
});

test("без конкурентов BUY уходит на minPrice", () => {
  const r = calculateNewPrice([], rule({ side: "BUY", competitors: [] }));
  assert.equal(r.targetPrice, 45);
});

test("фильтр по orderIds конкурента", () => {
  const book = [
    ord("rival", 46, { orderId: "wrong" }),
    ord("rival", 48, { orderId: "right" }),
  ];
  const r = calculateNewPrice(
    book,
    rule({
      competitors: [{ nickname: "rival", isEnabled: true, orderIds: ["right"] }],
    }),
  );
  assert.equal(r.targetPrice, 47.99);
});

test("фильтр по времени оплаты отбрасывает неподходящих", () => {
  const r = calculateNewPrice(
    [ord("rival", 47, { payTime: 60 })],
    rule({ allowedPayTimes: [15, 30], currentPrice: 48 }),
  );
  assert.equal(r.matchedCompetitor, undefined);
  assert.equal(r.targetPrice, 48); // удерживаем текущую цену
  assert.match(r.reason, /удерживаем/);
});

test("allowedPayTimes пустой (OKX) пропускает любое время оплаты", () => {
  const r = calculateNewPrice(
    [ord("rival", 47, { payTime: 99 })],
    rule({ allowedPayTimes: [] }),
  );
  assert.equal(r.targetPrice, 46.99);
});

test("payTime 0 (неизвестно) не отфильтровывается", () => {
  const r = calculateNewPrice(
    [ord("rival", 47, { payTime: 0 })],
    rule({ allowedPayTimes: [15] }),
  );
  assert.equal(r.targetPrice, 46.99);
});

test("SELL: конкурент ниже minPrice игнорируется, удерживаем цену", () => {
  const r = calculateNewPrice(
    [ord("rival", 44)],
    rule({ currentPrice: 47 }),
  );
  assert.equal(r.targetPrice, 47);
});

test("SELL: цель ниже minPrice -> возврат на maxPrice", () => {
  const r = calculateNewPrice([ord("rival", 45)], rule());
  assert.equal(r.targetPrice, 50);
});

test("удерживаемая цена зажимается в коридор", () => {
  const r = calculateNewPrice(
    [ord("rival", 44)],
    rule({ currentPrice: 99 }),
  );
  assert.equal(r.targetPrice, 50);
});

test("округление до копеек без дрейфа float", () => {
  const r = calculateNewPrice(
    [ord("rival", 47.3)],
    rule({ step: 0.1 }),
  );
  assert.equal(r.targetPrice, 47.2);
});

// ---- видимый потолок и собственное объявление ----

test("не гонимся за собственным объявлением (matchAll)", () => {
  const book = [ord("javelin", 48.45), ord("me", 48.46, { orderId: "OWN" })];
  const r = calculateNewPrice(
    book,
    rule({ side: "BUY", maxPrice: 55, matchAllCompetitors: true, competitors: [], ownAdId: "OWN" }),
  );
  assert.equal(r.matchedCompetitor?.nickName, "javelin");
  assert.equal(r.targetPrice, 48.46);
});

test("ownAdId сравнивается без учёта пробелов", () => {
  const book = [ord("me", 49, { orderId: "OWN" })];
  const r = calculateNewPrice(
    book,
    rule({ side: "BUY", matchAllCompetitors: true, competitors: [], ownAdId: " OWN " }),
  );
  assert.equal(r.matchedCompetitor, undefined);
});

test("конкурент выше потолка выдачи игнорируется, идём за следующим видимым", () => {
  const r = calculateNewPrice(
    [ord("hidden", 48.48), ord("visible", 48.4)],
    rule({
      side: "BUY",
      maxPrice: 55,
      visibleCeiling: 48.45,
      competitors: ["hidden", "visible"].map((nickname) => ({ nickname, isEnabled: true })),
    }),
  );
  assert.equal(r.matchedCompetitor?.nickName, "visible");
  assert.equal(r.targetPrice, 48.41);
});

test("все конкуренты выше потолка -> падаем на край коридора, а не держим цену", () => {
  const r = calculateNewPrice(
    [ord("hidden", 48.48)],
    rule({
      side: "BUY",
      minPrice: 46,
      maxPrice: 55,
      currentPrice: 48.45,
      visibleCeiling: 48.45,
      competitors: [{ nickname: "hidden", isEnabled: true }],
    }),
  );
  assert.equal(r.targetPrice, 46);
  assert.match(r.reason, /выше потолка/);
});

test("часть конкурентов отфильтрована по времени оплаты, остальные скрыты -> держим цену как раньше", () => {
  const r = calculateNewPrice(
    [ord("slow", 48.4, { payTime: 60 }), ord("hidden", 48.48)],
    rule({
      side: "BUY",
      maxPrice: 55,
      currentPrice: 48.43,
      visibleCeiling: 48.45,
      allowedPayTimes: [15],
      competitors: ["slow", "hidden"].map((nickname) => ({ nickname, isEnabled: true })),
    }),
  );
  assert.equal(r.targetPrice, 48.43);
  assert.match(r.reason, /удерживаем/);
});

test("конкурент ровно на потолке остаётся видимым", () => {
  const r = calculateNewPrice(
    [ord("rival", 48.45)],
    rule({
      side: "BUY",
      maxPrice: 55,
      visibleCeiling: 48.45,
      competitors: [{ nickname: "rival", isEnabled: true }],
    }),
  );
  assert.equal(r.matchedCompetitor?.nickName, "rival");
});

test("visibleCeiling null/не задан ничего не меняет", () => {
  for (const visibleCeiling of [null, undefined, NaN]) {
    const r = calculateNewPrice(
      [ord("rival", 60)],
      rule({ side: "BUY", maxPrice: 70, visibleCeiling: visibleCeiling as any }),
    );
    assert.equal(r.matchedCompetitor?.nickName, "rival");
  }
});
