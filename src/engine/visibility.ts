import { MarketOrder } from "./math";

export type VisibilityResult =
  | { action: "keep"; price: number }
  | { action: "cap"; price: number; ceiling: number }
  | { action: "skip"; ceiling: number };

export interface CeilingOptions {
  /** ID нашего объявления: исключается из расчёта. */
  ownAdId?: string;
  /** Минимум объявлений на одной цене, чтобы считать её "полкой" потолка. */
  minCluster: number;
}

const toCents = (p: number) => Math.round(p * 100);

/**
 * Bybit не показывает в органической выдаче объявления дороже допустимого
 * потолка (он плавает вместе с рынком). Выше потолка остаются:
 *  - рекламные объявления (платное размещение, API их не помечает);
 *  - скрытые объявления, которые API ещё отдаёт, а сайт нет.
 * Мерчанты, упёршиеся в потолок, выстраиваются в "полку": много объявлений на
 * одной и той же цене. Потолок органики = самая высокая цена, на которой стоит
 * не меньше `minCluster` объявлений. Одиночки выше полки считаются рекламой или
 * скрытыми и в расчёт не берутся.
 *
 * Возвращает null, если полку найти не удалось (тонкий рынок).
 */
export function findOrganicCeiling(
  orderBook: MarketOrder[],
  opts: CeilingOptions,
): number | null {
  const own = opts.ownAdId === undefined ? undefined : String(opts.ownAdId).trim();
  const counts = new Map<number, number>();

  for (const o of orderBook) {
    if (own !== undefined && String(o.orderId).trim() === own) continue;
    if (!Number.isFinite(o.price) || o.price <= 0) continue;
    const c = toCents(o.price);
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }

  let best: number | null = null;
  for (const [cents, n] of counts) {
    if (n >= opts.minCluster && (best === null || cents > best)) best = cents;
  }
  return best === null ? null : best / 100;
}

export interface VisibilityInput extends CeilingOptions {
  targetPrice: number;
  orderBook: MarketOrder[];
  /** Нижняя граница коридора правила. */
  minPrice: number;
}

/**
 * Не даёт цене уйти выше потолка органической выдачи: если мы бежим за
 * конкурентом, а выше потолка сайт уже ничего не показывает, ставим цену на
 * потолок. Как только конкурент снизится, обычная логика снова пойдёт за ним.
 *
 * "skip" — потолок ниже нижней границы правила, показываться в коридоре нельзя.
 */
export function capToOrganicCeiling(input: VisibilityInput): VisibilityResult {
  const { targetPrice, minPrice } = input;
  if (!Number.isFinite(targetPrice) || !(input.minCluster >= 1)) {
    return { action: "keep", price: targetPrice };
  }

  const ceiling = findOrganicCeiling(input.orderBook, input);
  if (ceiling === null || toCents(targetPrice) <= toCents(ceiling)) {
    return { action: "keep", price: targetPrice };
  }
  if (ceiling < minPrice) return { action: "skip", ceiling };
  return { action: "cap", price: ceiling, ceiling };
}
