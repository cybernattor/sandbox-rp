import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  arcDash, dashboardMode, damageAlert, dialArc, dialPoint, gearLabel, REDLINE_START, rpmScaleMax, rpmZone, speedLabel,
  speedScaleMax, WARN_START, DASHBOARD_COLLAPSED_KEY, WIDE_DASHBOARD_QUERY,
} from '../src/game/dashboardMath';
import { drivetrainSpec, UPSHIFT_AT } from '../src/game/drivetrain';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p: string[]) => readFileSync(join(root, ...p), 'utf8');
const fail = (msg: string): never => { console.error(`dashboard: FAIL - ${msg}`); process.exit(1); };

// Метки и зоны.
if (gearLabel(undefined) !== '' || gearLabel(-1) !== 'R' || gearLabel(0) !== 'N' || gearLabel(3) !== '3') fail('метки передач');
if (rpmZone(0.5) !== 'normal' || rpmZone(WARN_START) !== 'warn' || rpmZone(1) !== 'red') fail('зоны оборотов');
if (arcDash(-1) !== '0.0 100' || arcDash(2) !== '100.0 100' || arcDash(0.5) !== '50.0 100') fail('штрих дуги не зажат в 0..1');
if (speedLabel(-10) !== '36' || speedLabel(0) !== '0') fail('скорость без знака в км/ч');
// Красная зона не должна гореть перед каждым переключением вверх (тревога зря).
if (!(REDLINE_START > UPSHIFT_AT)) fail(`красная зона (${REDLINE_START}) начинается раньше переключения (${UPSHIFT_AT})`);
if (!(WARN_START < UPSHIFT_AT)) fail('жёлтая зона не успевает загореться до переключения');
drivetrainSpec('diesel', 85); // модуль подключён

// Круглые шкалы: геометрия, пределы, предупреждение, выбор вида.
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const [x0, y0] = dialPoint(0, 0, 0, 10);
const [x1, y1] = dialPoint(0, 0, 1, 10);
const [xm, ym] = dialPoint(0, 0, 0.5, 10);
if (!near(x0, 10 * Math.cos(Math.PI * 150 / 180)) || !near(y0, 5) || !near(x1, -x0) || !near(y1, 5)) fail('концы шкалы не на 150° и 30°');
if (!near(xm, 0) || !near(ym, -10)) fail('середина шкалы не вверху');
if (!near(dialPoint(0, 0, 5, 10)[0], x1) || !near(dialPoint(0, 0, -5, 10)[0], x0)) fail('стрелка не зажата в шкале');
if (!/ 1 1 /.test(dialArc(0, 0, 0, 1, 10)) || !/ 0 1 /.test(dialArc(0, 0, 0.9, 1, 10))) fail('флаг большой дуги');
if (speedScaleMax(85) !== 120 || speedScaleMax(160) !== 160 || speedScaleMax(5) !== 40) fail('предел шкалы скорости');
if (rpmScaleMax(2400) !== 3000 || rpmScaleMax(6200) !== 7000 || rpmScaleMax(7600) !== 8000 || rpmScaleMax(100) !== 2000) fail('предел шкалы оборотов');
if (damageAlert(100).level !== 'none' || damageAlert(41).level !== 'none') fail('предупреждение горит у целой машины');
if (damageAlert(40).level !== 'warn' || damageAlert(21).level !== 'warn' || damageAlert(40).text !== 'ПОВРЕЖДЕНИЯ 40%') fail('жёлтое предупреждение');
if (damageAlert(20).level !== 'crit' || damageAlert(-5).text !== 'СИЛЬНЫЕ ПОВРЕЖДЕНИЯ 0%') fail('красное предупреждение');
if (dashboardMode(true, true) !== 'pill' || dashboardMode(true, false) !== 'pill') fail('свёрнутая приборка не таблетка');
if (dashboardMode(false, true) !== 'dials' || dashboardMode(false, false) !== 'arc') fail('вид по размеру экрана');
if (!/min-height: 600px/.test(WIDE_DASHBOARD_QUERY) || !/min-width: 900px/.test(WIDE_DASHBOARD_QUERY)) fail('телефон в горизонтали попадает в широкий экран');
if (!/\.v1$/.test(DASHBOARD_COLLAPSED_KEY)) fail('ключ сворачивания без версии');

// Приборка крутит свой кадровый цикл и пишет в DOM: HUD обновляется раз в 200 мс, стрелка рывками.
const dash = read('src', 'components', 'Dashboard.tsx');
if (!/requestAnimationFrame\(tick\)/.test(dash) || !/cancelAnimationFrame/.test(dash)) fail('у приборки нет своего кадрового цикла');
if (/useState<\s*number/.test(dash) || /set(Speed|Rpm|Gear)\(/.test(dash)) fail('приборка держит значения в состоянии React, а не пишет в DOM');
if (!/id="btn-dashboard-toggle"/.test(dash) || !/localStorage\.setItem\(DASHBOARD_COLLAPSED_KEY/.test(dash) || !/aria-expanded/.test(dash)) fail('нет сворачивания с запоминанием');
if (!/mode === 'pill'/.test(dash) || !/mode === 'arc'/.test(dash) || !/mode === 'dials'/.test(dash)) fail('не все три вида приборки');
if (!/damageAlert\(v\.health\)/.test(dash)) fail('нет предупреждения о повреждениях');
if (!/\.textContent = /.test(dash) || !/setAttribute\('stroke-dasharray'/.test(dash)) fail('приборка не пишет значения в DOM');
if (!/pointer-events-none/.test(dash) || !/pointer-coarse:bottom-2/.test(dash)) fail('приборка перехватывает касания или лезет на кнопки на телефоне');

// Подключена только в машине; пешком скорость остаётся в HUD, в машине HUD её не дублирует.
const app = read('src', 'App.tsx');
if (!/\{gameStarted && inVehicle && <Dashboard vehicleRef=\{playerVehicleRef\} \/>\}/.test(app)) fail('приборка не показывается в машине');
const hud = read('src', 'components', 'HUD.tsx');
if (!/\{!playerVehicle && \(\s*<div className="flex items-baseline gap-1">/.test(hud)) fail('в панели HUD скорость дублируется в машине');
if (/hud-rpm/.test(hud)) fail('обороты остались и в HUD');

console.log('dashboard: OK - приборка по центру: скорость, передача, обороты, без мигания и дублей');
