/** Чистая математика приборной панели (`Dashboard.tsx`): метки и зоны, без React. */

/** С этой доли диапазона оборотов начинается красная зона. */
// Выше 0,92: автоматика переключается на 0,92 диапазона, красная зона не должна
// загораться перед каждым переключением. Горит у предела (верхняя передача, ограничитель).
export const REDLINE_START = 0.96;
/** И жёлтая «пора переключаться». */
export const WARN_START = 0.8;

export type RpmZone = 'normal' | 'warn' | 'red';

/** Метка передачи: `N` стоя, `R` назад, номер вперёд, пусто если оборотов ещё нет. */
export function gearLabel(gear: number | undefined) {
  if (gear === undefined) return '';
  if (gear < 0) return 'R';
  return gear === 0 ? 'N' : String(gear);
}

/** Цвет дуги: красная зона только цветом, без мигания (вредно для чувствительных к вспышкам). */
export function rpmZone(fraction: number): RpmZone {
  if (fraction >= REDLINE_START) return 'red';
  return fraction >= WARN_START ? 'warn' : 'normal';
}

/** Штрих дуги длиной в `pathLength = 100`: заполненная доля, дальше пусто. */
export function arcDash(fraction: number) {
  const filled = Math.min(1, Math.max(0, fraction)) * 100;
  return `${filled.toFixed(1)} 100`;
}

/** Скорость как целое число км/ч; м/с мира -> км/ч, знак не показываем. */
export function speedLabel(speedMs: number) {
  return String(Math.round(Math.abs(speedMs) * 3.6));
}

// ── Круглые шкалы (планшет и компьютер) ─────────────────────────────────────────────────

/** Развёртка шкалы: 240°, ноль внизу слева (150°), максимум внизу справа (30°). */
export const DIAL_START_DEG = 150;
export const DIAL_SWEEP_DEG = 240;

/** Точка на окружности шкалы: t от 0 до 1 вдоль развёртки. */
export function dialPoint(cx: number, cy: number, t: number, radius: number): [number, number] {
  const angle = ((DIAL_START_DEG + Math.min(1, Math.max(0, t)) * DIAL_SWEEP_DEG) * Math.PI) / 180;
  return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
}

/** Дуга шкалы от t=from до t=to как путь SVG. */
export function dialArc(cx: number, cy: number, from: number, to: number, radius: number) {
  const [x1, y1] = dialPoint(cx, cy, from, radius);
  const [x2, y2] = dialPoint(cx, cy, to, radius);
  const large = (to - from) * DIAL_SWEEP_DEG > 180 ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

/** Максимум шкалы скорости: кратен 40, чтобы четыре деления давали круглые числа. */
export function speedScaleMax(maxSpeedKmH: number) {
  return Math.max(40, Math.ceil(maxSpeedKmH / 40) * 40);
}

/** Максимум шкалы оборотов (об/мин): целые тысячи выше красной линии, деление = 1000. */
export function rpmScaleMax(redlineRpm: number) {
  return Math.max(2000, Math.ceil((redlineRpm * 1.05) / 1000) * 1000);
}

export type DamageLevel = 'none' | 'warn' | 'crit';

/** Предупреждение о повреждениях машины: одна строка, самое важное. */
export function damageAlert(health: number): { level: DamageLevel; text: string } {
  const value = Math.round(Math.max(0, Math.min(100, health)));
  if (value <= 20) return { level: 'crit', text: `СИЛЬНЫЕ ПОВРЕЖДЕНИЯ ${value}%` };
  if (value <= 40) return { level: 'warn', text: `ПОВРЕЖДЕНИЯ ${value}%` };
  return { level: 'none', text: '' };
}

/** Какой вид приборки: свёрнутая таблетка, одна дуга (телефон) или две шкалы (планшет, компьютер). */
export type DashboardMode = 'pill' | 'arc' | 'dials';

export function dashboardMode(collapsed: boolean, wide: boolean): DashboardMode {
  if (collapsed) return 'pill';
  return wide ? 'dials' : 'arc';
}

/** «Широкий» экран: планшет и компьютер, не телефон в горизонтали (там педали и стик занимают низ). */
export const WIDE_DASHBOARD_QUERY = '(min-height: 600px) and (min-width: 900px)';
export const DASHBOARD_COLLAPSED_KEY = 'sandbox-rp.dashboard.collapsed.v1';
