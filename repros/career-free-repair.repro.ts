import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atWorkshop, repairBill, repairCost, WORKSHOP_DISCOUNT } from '../src/game/repair';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fail = (msg: string): never => { console.error(`career-free-repair: FAIL - ${msg}`); process.exit(1); };

// Счёт: у сервиса со скидкой, вдали полный, целая машина бесплатна.
const full = repairCost(20, 100);
const cheap = repairBill(20, 100, true);
if (repairBill(20, 100, false) !== full) fail('вдали от сервиса счёт не полный');
if (!(cheap > 0 && cheap < full) || Math.abs(cheap - full * (1 - WORKSHOP_DISCOUNT)) > 10) fail(`скидка сервиса: ${cheap} из ${full}`);
if (repairBill(100, 100, true) !== 0) fail('целая машина стоит денег');

// Зона сервиса.
const pois = [{ type: 'workshop', x: 1000, y: 1000, width: 200, height: 160 }];
if (!atWorkshop(pois, 1000, 1000) || !atWorkshop(pois, 1090, 1000)) fail('центр сервиса не в зоне');
if (atWorkshop(pois, 1101, 1000) || atWorkshop([], 1000, 1000)) fail('зона сервиса шире радиуса или без сервиса');

// В Карьере ни сервис, ни гараж не лечат бесплатно (проверка по тексту App.tsx).
const app = readFileSync(join(root, 'src', 'App.tsx'), 'utf8');
if (!/v\.health < 100 && !MODE_RULES\[gameModeRef\.current\]\.economy\)/.test(app)) fail('авторемонт у сервиса работает в Карьере');
if (!/health: MODE_RULES\[gameModeRef\.current\]\.economy \? current\.health : 100/.test(app)) fail('гараж лечит в Карьере');
if (!/repairBill\(vehicle\.health, vehicle\.maxHealth,\s*!free && atWorkshop\(/.test(app)) fail('кнопка ремонта не знает про скидку сервиса');
const hud = readFileSync(join(root, 'src', 'components', 'HUD.tsx'), 'utf8');
if (!/economy && atWorkshop\(cityMap\.pois/.test(hud)) fail('HUD показывает цену без скидки сервиса');

console.log('career-free-repair: OK - в Карьере ремонт платный, у сервиса -50%, гараж не лечит');
