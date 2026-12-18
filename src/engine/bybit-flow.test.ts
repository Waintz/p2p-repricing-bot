import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateNewPrice, MarketOrder, RuleConfig } from "./math";
import { capToOrganicCeiling, findOrganicCeiling } from "./visibility";

const o = (nickName: string, price: number): MarketOrder => ({
  orderId: nickName + price,
  nickName,
  price,
  payTime: 15,
});

// Реальная выдача Bybit BUY USDT/UAH глазами сайта (потолок органики 48.45):
// BystraKassa 48.52 - реклама, Financier5 48.48 - скрыт, на 48.45 стоит 8 мерчантов.
const shelf = ["javelin", "Crypex", "obmen_minyta", "ТурбоОбмен", "LyamDvesti", "abletoto", "ШвидкоОбмін", "yaro01"];
const siteBook = (): MarketOrder[] => [
  o("-BystraKassa-", 48.52),
  o("Financier5", 48.48),
  ...shelf.map((n) => o(n, 48.45)),
  o("-BOSSmolokosos-", 48.4),
  o("prime_Exche", 48.37),
];

/** Тот же конвейер, что в воркере: потолок -> расчёт цены -> финальный кап. */
function decide(book: MarketOrder[], over: Partial<RuleConfig> = {}): number {
  const ownAdId = "OWN";
  const visibleCeiling = findOrganicCeiling(book, { ownAdId, minCluster: 3 });
  const cfg: RuleConfig = {
    side: "BUY",
    step: 0.01,
    minPrice: 46,
    maxPrice: 55,
    currentPrice: 48.45,
    allowedPayTimes: [],
    matchAllCompetitors: true,
    competitors: [],
    ownAdId,
    visibleCeiling,
    ...over,
  };
  const calc = calculateNewPrice(book, cfg);
  const capped = capToOrganicCeiling({
    targetPrice: calc.targetPrice,
    orderBook: book,
    ownAdId,
    minCluster: 3,
    minPrice: cfg.minPrice,
  });
  if (capped.action === "skip") throw new Error("skip");
  return capped.price;
}

const comps = (...nicks: string[]) => nicks.map((nickname) => ({ nickname, isEnabled: true }));

test("потолок из реальной выдачи = 48.45", () => {
  assert.equal(findOrganicCeiling(siteBook(), { minCluster: 3 }), 48.45);
});

test("перебиваем всех: реклама и скрытый игнорируются, встаём на полку 48.45", () => {
  assert.equal(decide(siteBook()), 48.45);
});

test("за скрытым Financier5 не идём - следим за видимым BOSSmolokosos (48.40 -> 48.41)", () => {
  assert.equal(
    decide(siteBook(), { matchAllCompetitors: false, competitors: comps("Financier5", "-BOSSmolokosos-") }),
    48.41,
  );
});

test("следим только за скрытым конкурентом -> падаем на минимум коридора", () => {
  assert.equal(
    decide(siteBook(), { matchAllCompetitors: false, competitors: comps("Financier5") }),
    46,
  );
});

test("следим только за рекламой BystraKassa (она выше потолка) -> минимум", () => {
  assert.equal(
    decide(siteBook(), { matchAllCompetitors: false, competitors: comps("-BystraKassa-") }),
    46,
  );
});

test("Financier5 снизился до 48.44 и снова виден -> идём за ним (48.45)", () => {
  const book = siteBook().map((x) => (x.nickName === "Financier5" ? { ...x, price: 48.44 } : x));
  assert.equal(
    decide(book, { matchAllCompetitors: false, competitors: comps("Financier5") }),
    48.45,
  );
});

test("потолок вырос до 48.49 -> Financier5 (48.48) снова виден, ставим 48.49", () => {
  const book = [
    o("-BystraKassa-", 48.52),
    ...shelf.map((n) => o(n, 48.49)),
    o("Financier5", 48.48),
  ];
  assert.equal(
    decide(book, { matchAllCompetitors: false, competitors: comps("Financier5") }),
    48.49,
  );
});

test("наше объявление на потолке не считается конкурентом и не образует полку", () => {
  const book = [...siteBook(), { ...o("me", 48.45), orderId: "OWN" }];
  assert.equal(decide(book), 48.45);
});
