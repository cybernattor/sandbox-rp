/** Service-station pricing: you pay for the damage, not a flat fee. */
export const REPAIR_RATE_PER_HEALTH = 40;

export function repairCost(health: number, maxHealth: number): number {
  const damage = Math.max(0, maxHealth - Math.max(0, health));
  if (damage < 0.5) return 0;
  return Math.ceil((damage * REPAIR_RATE_PER_HEALTH) / 10) * 10;
}

/** Скидка в зоне автосервиса (Карьера): сервис нужен как место, а не как бесплатная аптечка. */
export const WORKSHOP_DISCOUNT = 0.5;

interface Spot { type: string; x: number; y: number; width: number; height: number }

/** Машина в зоне автосервиса (тот же радиус, что у авторемонта в Песочнице). */
export function atWorkshop(pois: Spot[], x: number, y: number): boolean {
  const shop = pois.find((p) => p.type === 'workshop');
  return !!shop && Math.hypot(shop.x - x, shop.y - y) < Math.max(shop.width, shop.height) * 0.5;
}

/** Счёт за ремонт: у автосервиса со скидкой, круглый до 10 ₽. */
export function repairBill(health: number, maxHealth: number, inWorkshop: boolean): number {
  const full = repairCost(health, maxHealth);
  return inWorkshop ? Math.ceil((full * (1 - WORKSHOP_DISCOUNT)) / 10) * 10 : full;
}

export function formatRubles(value: number): string {
  return `${Math.round(value).toLocaleString('ru-RU')} ₽`;
}
