import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'src', 'App.tsx'), 'utf8');
const engine = readFileSync(join(root, 'src', 'audio', 'soundEngine.ts'), 'utf8');
const fail = (msg: string): never => { console.error(`app-drivetrain: FAIL - ${msg}`); process.exit(1); };

// Обороты считает drivetrain, а не звук: в App они считаются каждый кадр в машине,
// кладутся на машину для приборки и уходят в звук.
const call = app.indexOf('stepDrivetrain(drivetrainRef.current');
if (call < 0) fail('App не считает обороты игрока');
const around = app.slice(call, call + 800);
if (!/v\.rpm = /.test(around) || !/v\.gear = /.test(around)) fail('обороты и передача не попадают на машину для приборки');
if (!/sound\.updateEngine\(.*?rpmFraction: rpmFraction\(\w+, drive\.rpm\)[^}]*load: drive\.load[^}]*shifting: drive\.shiftLeft > 0/s.test(around)) fail('звук мотора не получает обороты, нагрузку и переключение из drivetrain');
// Вышел из машины — коробка сбрасывается, иначе в новой машине останется чужая передача.
if (!/drivetrainRef\.current = createDrivetrain\(\)/.test(app)) fail('при выходе из машины коробка не сбрасывается');
const dashboard = readFileSync(join(root, 'src', 'components', 'Dashboard.tsx'), 'utf8');
if (!/v\.rpm/.test(dashboard) || !/об\/мин/.test(dashboard)) fail('приборка не показывает обороты машины');
// Звук не выдумывает передачи по скорости сам.
if (/nextGear|GEAR_TOPS/.test(engine)) fail('soundEngine снова считает передачи сам');

console.log('app-drivetrain: OK - обороты считает drivetrain, звук и приборка читают их');
