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
