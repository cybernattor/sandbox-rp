// Сохранения Карьеры (этап 6): круг «сохранил-загрузил», копия .bak, миграции,
// сохранение новее игры, пределы значений, запись из другой вкладки, файл
// импорта и экспорта, позиция после загрузки. Песочница ничего не пишет.
import {
  CAREER_SCHEMA, DEFAULT_COLOR, DEFAULT_VEHICLE, LIMITS, MIN_LOADED_HEALTH, applyCareerData, defaultCareerData,
  parseEnvelope, parseCareerData, snapshotCareer,
} from '../src/game/careerSave';
import type { CareerData } from '../src/game/careerSave';
import { CityMap, WORLD_SIZE } from '../src/game/cityMap';
import { MODE_RULES } from '../src/game/gameMode';
import {
  SAVES_KEY_PREFIX, exportSlot, handleOf, importSlot, loadSlot, startNewSlot, writeSlot, MAX_IMPORT_CHARS,
} from '../src/game/saveStorage';
import type { KeyValueStore, SaveContext } from '../src/game/saveStorage';
import { DEPOT_START, isClearOfBuildings } from '../src/game/spawn';
import { USER_PREFERENCES_STORAGE_KEY } from '../src/game/userPreferences';
import type { PlayerCharacter, VehicleInstance } from '../src/types';

function fail(message: string): never { throw new Error(message); }
/** Причина отказа: без strict TS не сужает результат по ok. */
const reasonOf = (result: object): string | null => ('reason' in result ? String((result as { reason: unknown }).reason) : null);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const memoryStore = (): KeyValueStore & { data: Map<string, string>; failWrites: boolean } => {
  const data = new Map<string, string>();
  const store = {
    data,
    failWrites: false,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (store.failWrites) throw new Error('QuotaExceededError');
      data.set(key, value);
    },
    removeItem: (key: string) => { data.delete(key); },
  };
  return store;
};
let clock = 1_800_000_000_000;
let ids = 0;
const contextOf = (store: KeyValueStore | null): SaveContext => ({
  store,
  now: () => (clock += 1000),
  newId: () => `career-${++ids}`,
});

const sample = (): CareerData => ({
  money: 41250, xp: 640, level: 2, reputation: 71.5,
  inventory: { repairKits: 2, fuelCans: 5 },
  vehicle: { type: 'sedan', color: '#0284c7', health: 63, position: { x: 1200, y: 1300, angle: 1.5 } },
});
const MAIN = `${SAVES_KEY_PREFIX}.main`;
const BACKUP = `${SAVES_KEY_PREFIX}.main.bak`;

/** Ключ сохранений не совпадает с ключом настроек, и запись не трогает его. */
{
  if ((SAVES_KEY_PREFIX as string) === USER_PREFERENCES_STORAGE_KEY || (MAIN as string) === USER_PREFERENCES_STORAGE_KEY) fail('сохранения пишутся в ключ настроек');
  const store = memoryStore();
  store.setItem(USER_PREFERENCES_STORAGE_KEY, '{"muted":true}');
  writeSlot('main', sample(), 'Игрок', null, contextOf(store));
  if (store.getItem(USER_PREFERENCES_STORAGE_KEY) !== '{"muted":true}') fail('запись сохранения изменила настройки');
}

/** Круг «сохранил-загрузил»: данные те же, служебные поля заполнены, ревизия растёт. */
{
  const store = memoryStore();
  const ctx = contextOf(store);
  if (loadSlot('main', ctx).status !== 'none') fail('пустое хранилище не none');
  const first = writeSlot('main', sample(), 'Игрок', null, ctx);
  if (!first.ok || first.handle.revision !== 1) fail('первая запись не создала ревизию 1');
  const loaded = loadSlot('main', ctx);
  if (loaded.status !== 'ok' || loaded.fromBackup) fail('записанное не читается');
  if (loaded.status === 'ok') {
    if (!same(loaded.save.data, sample())) fail(`данные изменились при круге: ${JSON.stringify(loaded.save.data)}`);
    if (loaded.save.schema !== CAREER_SCHEMA || loaded.save.kind !== 'career' || loaded.save.mode !== 'career' || !loaded.save.id) fail('конверт неполный');
    const second = writeSlot('main', { ...sample(), money: 99 }, 'Игрок', handleOf(loaded.save), ctx);
    if (!second.ok || second.handle.revision !== 2 || second.handle.id !== loaded.save.id || second.handle.createdAt !== loaded.save.createdAt) {
      fail('повторная запись сменила id или не подняла ревизию');
    }
  }
}

/** Битая основная запись откатывается на копию; обе битые — corrupt. */
{
  const store = memoryStore();
  const ctx = contextOf(store);
  const a = writeSlot('main', sample(), 'Игрок', null, ctx);
  if (!a.ok) fail('запись');
  const b = writeSlot('main', { ...sample(), money: 777 }, 'Игрок', a.handle, ctx);
  if (!b.ok) fail('вторая запись');
  store.data.set(MAIN, store.data.get(MAIN)!.slice(0, 40)); // оборванная запись
  const rescued = loadSlot('main', ctx);
  if (rescued.status !== 'ok' || !rescued.fromBackup || rescued.save.data.money !== 41250) fail('битая запись не откатилась на копию');
  // Запись поверх битой не копирует битое в .bak.
  const again = writeSlot('main', { ...sample(), money: 5 }, 'Игрок', null, ctx);
  if (!again.ok) fail('запись поверх битой не прошла');
  if (loadSlot('main', ctx).status !== 'ok') fail('после записи поверх битой ячейка не читается');
  store.data.set(MAIN, '{bad'); store.data.set(BACKUP, 'тоже мусор');
  if (loadSlot('main', ctx).status !== 'corrupt') fail('две битые записи не corrupt');
  const heal = writeSlot('main', sample(), 'Игрок', null, ctx);
  if (!heal.ok) fail('из corrupt нельзя начать запись: игрок остался бы без сохранений');
}

/** Сохранение новее игры не грузится, не перезаписывается, не стирается «Новой игрой» без следа. */
{
  const store = memoryStore();
  const ctx = contextOf(store);
  const future = JSON.stringify({ schema: CAREER_SCHEMA + 5, id: 'x', kind: 'career', data: { новое: true } });
  store.data.set(MAIN, future);
  const loaded = loadSlot('main', ctx);
  if (loaded.status !== 'too-new' || loaded.schema !== CAREER_SCHEMA + 5) fail('сохранение из будущего не too-new');
  const write = writeSlot('main', sample(), 'Игрок', null, ctx);
  if (write.ok || reasonOf(write) !== 'too-new') fail('сохранение из будущего перезаписано');
  if (store.data.get(MAIN) !== future) fail('запись изменила сохранение из будущего');
  const imported = importSlot(JSON.stringify({ schema: CAREER_SCHEMA, id: 'y' }), 'main', ctx);
  if (imported.ok || store.data.get(MAIN) !== future) fail('импорт затёр сохранение из будущего');
  const fresh = startNewSlot('main', sample(), 'Игрок', ctx);
  if (!fresh.ok || store.data.get(BACKUP) !== future) fail('«Новая игра» не оставила сохранение из будущего в .bak');
}

/** Миграции идут по шагам; нет шага или он упал — corrupt, а не молчаливая потеря. */
{
  const v1 = JSON.stringify({
    schema: 1, id: 'm', kind: 'career', name: 'Игрок', createdAt: 1, updatedAt: 2, revision: 3, mode: 'career',
    data: { money: 10, xp: 0, level: 1, reputation: 50, inventory: { repairKits: 1, fuelCans: 1 },
      vehicle: { type: 'sedan', color: '#fff', health: 90, position: null } },
  });
  const up = parseEnvelope(v1, 3, {
    1: (data) => ({ ...(data as object), money: (data as CareerData).money + 100 }),
    2: (data) => ({ ...(data as object), xp: 55 }),
  });
  if (up.status !== 'ok' || up.save.data.money !== 110 || up.save.data.xp !== 55 || up.save.schema !== 3) fail('миграция 1→2→3 не применилась');
  if (parseEnvelope(v1, 2, {}).status !== 'corrupt') fail('нет шага миграции, а сохранение прочиталось');
  if (parseEnvelope(v1, 2, { 1: () => { throw new Error('x'); } }).status !== 'corrupt') fail('упавшая миграция не corrupt');
}

/** Пределы: лишнее подрезается, не число — битое сохранение, неизвестная машина заменяется. */
{
  const raw = (patch: Record<string, unknown>, vehicle: Record<string, unknown> = {}) => ({
    ...sample(), ...patch, vehicle: { ...sample().vehicle, ...vehicle },
  });
  const huge = parseCareerData(raw({ money: 1e15, xp: -5, level: 0, reputation: 500, inventory: { repairKits: -4, fuelCans: 1e9 } }));
  if (!huge || huge.money !== LIMITS.moneyMax || huge.xp !== 0 || huge.level !== 1 || huge.reputation !== 100
    || huge.inventory.repairKits !== 0 || huge.inventory.fuelCans !== LIMITS.itemMax) fail(`пределы не соблюдены: ${JSON.stringify(huge)}`);
  if (parseCareerData(raw({ money: -1e12 }))!.money !== LIMITS.moneyMin) fail('долг глубже дна');
  for (const bad of ['100', null, NaN, undefined, {}]) {
    if (parseCareerData(raw({ money: bad })) !== null) fail(`деньги ${String(bad)} приняты за число`);
  }
  if (parseCareerData(null) !== null || parseCareerData([]) !== null || parseCareerData('x') !== null) fail('не объект принят за данные');
  if (parseCareerData({ ...raw({}), inventory: null }) !== null) fail('нет инвентаря, а данные приняты');
  const odd = parseCareerData(raw({}, { type: 'ракета', color: 'red;}', position: { x: 1 } }));
  if (!odd || odd.vehicle.type !== DEFAULT_VEHICLE || odd.vehicle.color !== DEFAULT_COLOR || odd.vehicle.position !== null) fail('неизвестная машина, цвет или позиция не заменены');
  if (parseCareerData(raw({}, { type: '__proto__' }))!.vehicle.type !== DEFAULT_VEHICLE) fail('служебное имя принято за машину');
  if (parseCareerData(raw({}, { health: 500 }))!.vehicle.health !== 100) fail('здоровье выше 100');
  if (parseCareerData(raw({}, { health: 'много' })) !== null) fail('здоровье строкой принято');
  // Чужой режим и вид в конверте не годятся.
  const env = (patch: Record<string, unknown>) => JSON.stringify({
    schema: 1, id: 'e', kind: 'career', name: '', createdAt: 1, updatedAt: 2, revision: 1, mode: 'career', data: sample(), ...patch,
  });
  if (parseEnvelope(env({})).status !== 'ok') fail('целый конверт не принят');
  for (const patch of [{ mode: 'sandbox' }, { kind: 'world' }, { id: '' }, { revision: 'x' }, { schema: 0 }, { schema: 1.5 }]) {
    if (parseEnvelope(env(patch)).status !== 'corrupt') fail(`конверт ${JSON.stringify(patch)} принят`);
  }
}

/** Запись из другой вкладки: вторая вкладка не затирает чужую запись молча. */
{
  const store = memoryStore();
  const tabA = contextOf(store);
  const tabB = contextOf(store);
  const a1 = writeSlot('main', sample(), 'А', null, tabA);
  const loadedB = loadSlot('main', tabB);
  if (!a1.ok || loadedB.status !== 'ok') fail('подготовка');
  if (loadedB.status === 'ok') {
    const b1 = writeSlot('main', { ...sample(), money: 1 }, 'Б', handleOf(loadedB.save), tabB);
    if (!b1.ok) fail('вкладка Б не смогла писать после загрузки');
    const a2 = writeSlot('main', { ...sample(), money: 2 }, 'А', a1.handle, tabA);
    if (a2.ok || reasonOf(a2) !== 'conflict') fail('вкладка А затёрла запись вкладки Б');
    const now = loadSlot('main', tabA);
    if (now.status !== 'ok' || now.save.data.money !== 1) fail('после конфликта в ячейке не запись Б');
    const blind = writeSlot('main', sample(), 'В', null, contextOf(store));
    if (blind.ok || reasonOf(blind) !== 'conflict') fail('вкладка, ничего не читавшая, затёрла существующее сохранение');
  }
}

/** Хранилище недоступно или переполнено: игра не падает, запись честно отказывает. */
{
  const noStore = contextOf(null);
  if (loadSlot('main', noStore).status !== 'none') fail('без хранилища не none');
  const denied = writeSlot('main', sample(), 'Игрок', null, noStore);
  if (denied.ok || reasonOf(denied) !== 'storage') fail('без хранилища запись прошла');
  const store = memoryStore();
  const ctx = contextOf(store);
  const ok = writeSlot('main', sample(), 'Игрок', null, ctx);
  if (!ok.ok) fail('подготовка');
  store.failWrites = true;
  const full = writeSlot('main', { ...sample(), money: 3 }, 'Игрок', ok.handle, ctx);
  if (full.ok || reasonOf(full) !== 'storage') fail('переполненное хранилище не отказало');
  store.failWrites = false;
  const still = loadSlot('main', ctx);
  if (still.status !== 'ok' || still.save.data.money !== 41250) fail('после сбоя записи сохранение испорчено');
}

/** Файл: экспорт-импорт без потерь на другом устройстве, мусор и великан отклоняются. */
{
  const phone = memoryStore();
  const tablet = memoryStore();
  const ctxPhone = contextOf(phone);
  const ctxTablet = contextOf(tablet);
  writeSlot('main', sample(), 'Игрок', null, ctxPhone);
  const file = exportSlot('main', ctxPhone);
  if (!file || !/^sandbox-rp-career-\d{4}-\d{2}-\d{2}\.json$/.test(file.filename)) fail('экспорт без файла или с неверным именем');
  const imported = importSlot(file!.text, 'main', ctxTablet);
  if (!imported.ok) fail(`импорт не прошёл: ${JSON.stringify(imported)}`);
  const onTablet = loadSlot('main', ctxTablet);
  if (onTablet.status !== 'ok' || !same(onTablet.save.data, sample()) || onTablet.save.revision !== 1) fail('данные после импорта не совпали');
  // Импорт поверх существующего: старое в .bak, ревизия растёт.
  const second = importSlot(file!.text, 'main', ctxTablet);
  if (!second.ok || second.save.revision !== 2 || !tablet.data.has(BACKUP)) fail('повторный импорт не поднял ревизию или не сохранил копию');
  if (exportSlot('main', contextOf(memoryStore())) !== null) fail('экспорт пустой ячейки вернул файл');
  for (const junk of ['', 'не json', '[]', '{"schema":1}', JSON.stringify({ ...JSON.parse(file!.text), mode: 'sandbox' })]) {
    const result = importSlot(junk, 'main', ctxTablet);
    if (result.ok || reasonOf(result) !== 'corrupt') fail(`мусор принят как сохранение: ${junk.slice(0, 20)}`);
  }
  const big = importSlot(' '.repeat(MAX_IMPORT_CHARS + 1), 'main', ctxTablet);
  if (big.ok || reasonOf(big) !== 'too-big') fail('огромный файл принят');
  const after = loadSlot('main', ctxTablet);
  if (after.status !== 'ok' || after.save.revision !== 2) fail('неудачный импорт испортил ячейку');
}

/** «Новая игра» начинает с ревизии 1 и новым id; прежнее остаётся в .bak. */
{
  const store = memoryStore();
  const ctx = contextOf(store);
  const old = writeSlot('main', sample(), 'Игрок', null, ctx);
  if (!old.ok) fail('подготовка');
  const fresh = startNewSlot('main', defaultCareerData(), 'Игрок', ctx);
  if (!fresh.ok || fresh.handle.revision !== 1 || fresh.handle.id === old.handle.id) fail('новая игра без нового id');
  const backup = store.data.get(BACKUP);
  if (!backup || !backup.includes('41250')) fail('прежнее сохранение не осталось в .bak');
  const stale = writeSlot('main', sample(), 'Игрок', old.handle, ctx);
  if (stale.ok || reasonOf(stale) !== 'conflict') fail('вкладка со старым сохранением перезаписала новую игру');
}

/** Снимок и применение: позиция, мост, дом, края мира, здоровье, скорость. */
{
  const map = new CityMap();
  const stats = (): Pick<PlayerCharacter, 'money' | 'xp' | 'level' | 'reputation' | 'inventory'> => ({
    money: 12345.4, xp: 99.6, level: 3, reputation: 40, inventory: { repairKits: 1, fuelCans: 0 },
  });
  const car = (patch: Partial<VehicleInstance> = {}): VehicleInstance => ({
    id: 'player_kamaz_primary', type: 'taxi', x: 1500, y: 1500, angle: 0.5, speed: 9, steeringAngle: 0.3, angularVelocity: 1,
    color: '#123456', health: 80, maxHealth: 100, headlights: 1, turnSignal: 'left', isBraking: true, isReversing: true,
    isHonking: true, isSiren: true, isPlayer: true, smokeTimer: 0, dazedTimer: 2, slideAngle: 0.4, gradeLevel: 'bridge', gradeZone: 'ramp', ...patch,
  });
  const walker = (): PlayerCharacter => ({
    x: 0, y: 0, angle: 0, speed: 3, health: 100, maxHealth: 100, inVehicleId: null, isRunning: false,
    name: 'Игрок', ...stats(), gradeLevel: 'tunnel', gradeZone: 'covered',
  });

  const snap = snapshotCareer(stats(), car({ gradeLevel: undefined }));
  if (snap.money !== 12345 || snap.xp !== 100 || snap.vehicle.position?.x !== 1500) fail('снимок не округлил или потерял позицию');
  if (snapshotCareer(stats(), car({ gradeLevel: 'bridge' })).vehicle.position !== null) fail('позиция на мосту сохранена');
  if (snapshotCareer(stats(), car({ gradeLevel: 'ground' })).vehicle.position === null) fail('позиция на земле не сохранена');

  // Найти свободное место и дом, чтобы проверка не зависела от случайной точки.
  let freeX = 0; let freeY = 0;
  for (let x = 400; x < WORLD_SIZE - 400 && !freeX; x += 60) {
    for (let y = 400; y < WORLD_SIZE - 400; y += 60) if (isClearOfBuildings(map, x, y)) { freeX = x; freeY = y; break; }
  }
  const house = map.buildings[0];
  if (!freeX || !house) fail('на карте нет ни свободного места, ни дома');
  const apply = (position: CareerData['vehicle']['position'], health = 60) => {
    const vehicle = car(); const char = walker();
    applyCareerData({ ...sample(), vehicle: { ...sample().vehicle, position, health } }, char, vehicle, map);
    return { vehicle, char };
  };

  const ok = apply({ x: freeX, y: freeY, angle: 2 });
  if (ok.vehicle.x !== freeX || ok.vehicle.y !== freeY || ok.vehicle.angle !== 2) fail('свободная позиция не восстановлена');
  if (ok.vehicle.speed !== 0 || ok.vehicle.steeringAngle !== 0 || ok.vehicle.angularVelocity !== 0 || ok.vehicle.slideAngle !== 0 || ok.vehicle.dazedTimer !== 0) fail('машина после загрузки не стоит спокойно');
  if (ok.vehicle.turnSignal !== 'none' || ok.vehicle.isSiren || ok.vehicle.isHonking || ok.vehicle.isBraking || ok.vehicle.isReversing) fail('сигналы не сброшены');
  if (ok.vehicle.gradeLevel !== undefined || ok.char.gradeLevel !== undefined) fail('уровень моста не сброшен');
  if (ok.vehicle.type !== 'sedan' || ok.vehicle.color !== '#0284c7' || ok.vehicle.health !== 60) fail('машина не восстановлена');
  if (ok.char.inVehicleId !== ok.vehicle.id || ok.char.x !== freeX || ok.char.money !== 41250 || ok.char.level !== 2 || ok.char.inventory.fuelCans !== 5) fail('игрок не в машине или статы не применены');
  for (const [label, pos] of [
    ['в доме', { x: house.x, y: house.y, angle: 0 }],
    ['за краем мира', { x: WORLD_SIZE + 50, y: 100, angle: 0 }],
    ['в углу 0,0', { x: 0, y: 0, angle: 0 }],
    ['без позиции', null],
  ] as const) {
    const moved = apply(pos);
    if (moved.vehicle.x !== DEPOT_START.x || moved.vehicle.y !== DEPOT_START.y || moved.char.x !== DEPOT_START.x) fail(`позиция «${label}» не вернула в депо`);
  }
  if (apply(null, 0).vehicle.health !== MIN_LOADED_HEALTH) fail('разбитая машина ожила не до минимального здоровья');
  if (apply(null, 100).vehicle.health !== 100) fail('целая машина потеряла здоровье');
}

/** Песочница не сохраняет, Карьера сохраняет — решает MODE_RULES. */
if (MODE_RULES.sandbox.persistence || !MODE_RULES.career.persistence) fail('правила сохранения по режимам перепутаны');

console.log('career-save ok');
