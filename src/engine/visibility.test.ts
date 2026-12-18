import { test } from "node:test";
import assert from "node:assert/strict";
import {
  capToOrganicCeiling,
  findOrganicCeiling,
  VisibilityInput,
} from "./visibility";
import { calculateNewPrice, MarketOrder, RuleConfig } from "./math";

const o = (nickName: string, price: number, orderId = nickName): MarketOrder => ({
  orderId,
  nickName,
  price,
  payTime: 15,
});

// Живая выдача Bybit BUY USDT/UAH, как её видит сайт (порядок = порядок на сайте).
// mria_trading 48.80 на сайте не показывается, BystraKassa 48.52 - реклама,
// органический потолок 48.49 (десять мерчантов упёрлись в него).
const liveBuy = (): MarketOrder[] => [
  o("mria_trading", 48.8, "ad-hidden"),
  o("-BystraKassa-", 48.52),
  o("bober24", 48.49),
  o("javelin", 48.49),
  o("Crypex", 48.49),
  o("mria_trading", 48.49, "mria-2"),
  o("obmen_minyta", 48.49),
  o("LyamDvesti", 48.49),
  o("ТурбоОбмен", 48.49),
  o("abletoto", 48.49),
  o("ШвидкоОбмін", 48.49),
  o("X-Drive", 48.49),
  o("Financier5", 48.48),
  o("-BOSSmolokosos-", 48.4),
];

const input = (over: Partial<VisibilityInput> = {}): VisibilityInput => ({
  targetPrice: 48.5,
  orderBook: liveBuy(),
  minCluster: 3,
  minPrice: 46,
  ...over,
});

test("потолок органики = верхняя полка из 10 объявлений, а не реклама и не скрытое", () => {
  assert.equal(findOrganicCeiling(liveBuy(), { minCluster: 3 }), 48.49);
});

test("кейс из лога: 48.50 выше потолка -> ставим 48.49", () => {
  assert.deepEqual(capToOrganicCeiling(input()), {
    action: "cap",
    price: 48.49,
    ceiling: 48.49,
  });
});

test("погоня за рекламным 48.52: цель 48.53 режется до 48.49", () => {
  const r = capToOrganicCeiling(input({ targetPrice: 48.53 }));
  assert.equal((r as any).price, 48.49);
});

test("цель на самом потолке не меняется", () => {
  assert.equal(capToOrganicCeiling(input({ targetPrice: 48.49 })).action, "keep");
});

test("конкурент упал до 48.45 -> бот прыгает за ним на 48.46 (потолок не мешает)", () => {
  const book = liveBuy().map((x) => (x.nickName === "bober24" ? { ...x, price: 48.45 } : x));
  // остальные на 48.49 всё ещё образуют полку; идём за тем, кто упал
  const rule: RuleConfig = {
    side: "BUY",
    step: 0.01,
    minPrice: 46,
    maxPrice: 49,
    allowedPayTimes: [],
    competitors: [{ nickname: "bober24", isEnabled: true }],
  };
  const calc = calculateNewPrice(book, rule);
  assert.equal(calc.targetPrice, 48.46);
  assert.equal(capToOrganicCeiling(input({ orderBook: book, targetPrice: calc.targetPrice })).action, "keep");
});

test("потолок плавает вместе с рынком", () => {
  const shifted = liveBuy().map((x) => ({ ...x, price: x.price - 1 }));
  assert.equal(findOrganicCeiling(shifted, { minCluster: 3 }), 47.49);
  const r = capToOrganicCeiling(input({ orderBook: shifted, targetPrice: 47.6 }));
  assert.equal((r as any).price, 47.49);
});

test("наше объявление не образует полку и не учитывается", () => {
  const book = [o("rival", 48.0), o("a", 47.9), o("b", 47.5), o("OWN1", 48.49, "OWN"), o("OWN2", 48.49, "OWN")];
  assert.equal(findOrganicCeiling(book, { minCluster: 2, ownAdId: "OWN" }), null);
  assert.equal(findOrganicCeiling(book, { minCluster: 2 }), 48.49);
});

test("полка не найдена (тонкий рынок) -> не ограничиваем", () => {
  const thin = [o("a", 48), o("b", 47.9), o("c", 47.8)];
  assert.deepEqual(capToOrganicCeiling(input({ orderBook: thin, targetPrice: 50 })), {
    action: "keep",
    price: 50,
  });
});

test("minCluster регулирует чувствительность", () => {
  const book = [o("hidden", 49), o("p1", 48.5), o("p2", 48.5), o("x", 48), o("y", 48), o("z", 48)];
  assert.equal(findOrganicCeiling(book, { minCluster: 2 }), 48.5);
  assert.equal(findOrganicCeiling(book, { minCluster: 3 }), 48);
});

test("потолок ниже minPrice правила -> skip", () => {
  const r = capToOrganicCeiling(input({ minPrice: 49, targetPrice: 49.5 }));
  assert.deepEqual(r, { action: "skip", ceiling: 48.49 });
});

test("мусорные цены игнорируются, плохие параметры не ломают", () => {
  const dirty = [...liveBuy(), o("n", NaN, "n1"), o("z", 0, "z1"), o("m", -3, "m1")];
  assert.equal(findOrganicCeiling(dirty, { minCluster: 3 }), 48.49);
  assert.equal(capToOrganicCeiling(input({ targetPrice: NaN })).action, "keep");
  assert.equal(capToOrganicCeiling(input({ minCluster: 0, targetPrice: 60 })).action, "keep");
});

test("сравнение в копейках: 48.490000001 не считается выше потолка", () => {
  assert.equal(capToOrganicCeiling(input({ targetPrice: 48.490000001 })).action, "keep");
});
