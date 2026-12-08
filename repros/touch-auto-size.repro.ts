import { autoUiScale, loadLayout } from '../src/components/VirtualControls';

const failures: string[] = [];
const near = (name: string, actual: number, expected: number) => {
  if (Math.abs(actual - expected) > 1e-9) failures.push(`${name}: ${actual} вместо ${expected}`);
};

// Авторазмер идёт от короткой стороны, зажат между 0,85 и 1,7.
near('телефон 844x390', autoUiScale(844, 390), 390 / 400);
near('телефон в портрете 390x844', autoUiScale(390, 844), 390 / 400);
near('очень низкий экран 640x300', autoUiScale(640, 300), 0.85);
near('планшет 1280x800', autoUiScale(1280, 800), 1.7);
near('экран 400', autoUiScale(900, 400), 1);

// Раскладка по умолчанию — авто; старые записи без версии тоже читаются как авто.
let stored: string | null = null;
(globalThis as unknown as Record<string, unknown>).localStorage = {
  getItem: () => stored,
  setItem: (_: string, v: string) => { stored = v; },
};
if (loadLayout().scale !== 'auto') failures.push('без записи размер должен быть auto');
stored = JSON.stringify({ lefty: true, scale: 1, heading: true });
const legacy = loadLayout();
if (legacy.scale !== 'auto' || !legacy.lefty) failures.push('старая запись scale:1 должна стать auto и сохранить lefty');
stored = JSON.stringify({ lefty: false, scale: 1.15, heading: true, v: 2 });
if (loadLayout().scale !== 1.15) failures.push('явный выбор L в новой записи потерян');
stored = JSON.stringify({ lefty: false, scale: 1, heading: true, v: 2 });
if (loadLayout().scale !== 1) failures.push('явный выбор M в новой записи потерян');
stored = JSON.stringify({ lefty: false, scale: 7, heading: true, v: 2 });
if (loadLayout().scale !== 'auto') failures.push('мусорный размер должен стать auto');

if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log('FIXED: размер кнопок по умолчанию авто; ручной выбор и старые записи не ломаются.');
