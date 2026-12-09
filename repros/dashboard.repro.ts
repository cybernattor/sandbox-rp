import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { arcDash, gearLabel, REDLINE_START, rpmZone, speedLabel, WARN_START } from '../src/game/dashboardMath';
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

// Приборка крутит свой кадровый цикл и пишет в DOM: HUD обновляется раз в 200 мс, стрелка рывками.
const dash = read('src', 'components', 'Dashboard.tsx');
if (!/requestAnimationFrame\(tick\)/.test(dash) || !/cancelAnimationFrame/.test(dash)) fail('у приборки нет своего кадрового цикла');
if (/useState/.test(dash)) fail('приборка держит обороты в состоянии React, а не пишет в DOM');
if (!/\.textContent = /.test(dash) || !/setAttribute\('stroke-dasharray'/.test(dash)) fail('приборка не пишет значения в DOM');
if (!/pointer-events-none/.test(dash) || !/pointer-coarse:bottom-2/.test(dash)) fail('приборка перехватывает касания или лезет на кнопки на телефоне');

// Подключена только в машине; пешком скорость остаётся в HUD, в машине HUD её не дублирует.
const app = read('src', 'App.tsx');
if (!/\{gameStarted && inVehicle && <Dashboard vehicleRef=\{playerVehicleRef\} \/>\}/.test(app)) fail('приборка не показывается в машине');
const hud = read('src', 'components', 'HUD.tsx');
if (!/\{!playerVehicle && \(\s*<div className="flex items-baseline gap-1">/.test(hud)) fail('в панели HUD скорость дублируется в машине');
if (/hud-rpm/.test(hud)) fail('обороты остались и в HUD');

console.log('dashboard: OK - приборка по центру: скорость, передача, обороты, без мигания и дублей');
