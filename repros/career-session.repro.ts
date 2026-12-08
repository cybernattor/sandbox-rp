// Сессия сохранения Карьеры целиком, как её ведёт App.tsx: первый запуск,
// автосохранение, «Продолжить» в новой вкладке, битое и будущее сохранение,
// чужая вкладка, Песочница, импорт. Хранилище подставное.
import { CityMap } from '../src/game/cityMap';
import { CareerSaveSession } from '../src/game/careerSession';
import { SAVES_KEY_PREFIX } from '../src/game/saveStorage';
import type { KeyValueStore, SaveContext } from '../src/game/saveStorage';
import { DEPOT_START } from '../src/game/spawn';
import type { PlayerCharacter, VehicleInstance } from '../src/types';

function fail(message: string): never { throw new Error(message); }
const statusOf = (result: object): string | null => ('status' in result ? String((result as { status: unknown }).status) : null);
const reasonOf = (result: object | null): string | null => (result && 'reason' in result ? String((result as { reason: unknown }).reason) : null);

const map = new CityMap();
const memoryStore = () => {
  const data = new Map<string, string>();
  const store: KeyValueStore & { data: Map<string, string> } = {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
  };
  return store;
};
let clock = 1_800_000_000_000;
let ids = 0;
const ctxOf = (store: KeyValueStore | null): SaveContext => ({ store, now: () => (clock += 1000), newId: () => `c${++ids}` });
const MAIN = `${SAVES_KEY_PREFIX}.main`;
const BACKUP = `${MAIN}.bak`;

const world = () => {
  const vehicle: VehicleInstance = {
    id: 'player_kamaz_primary', type: 'bus', x: 2000, y: 2000, angle: 1, speed: 4, steeringAngle: 0, angularVelocity: 0,
    color: '#0284c7', health: 70, maxHealth: 100, headlights: 1, turnSignal: 'none', isBraking: false, isReversing: false,
    isHonking: false, isSiren: false, isPlayer: true, smokeTimer: 0,
  };
  const char: PlayerCharacter = {
    x: 2000, y: 2000, angle: 1, speed: 0, health: 100, maxHealth: 100, inVehicleId: vehicle.id, isRunning: false, name: 'Игрок',
    money: 111, xp: 1, level: 9, reputation: 5, inventory: { repairKits: 0, fuelCans: 0 },
  };
  return { vehicle, char };
};

/** Первый запуск: стартовое состояние, машина и цвет прежние, запись открыта. */
{
  const store = memoryStore();
  const session = new CareerSaveSession(ctxOf(store));
  const { vehicle, char } = world();
  if (session.peek().status !== 'none') fail('пустое хранилище не none');
  if (session.persist(char, vehicle) !== null) fail('запись до старта игры');
  const start = session.startNew(char, vehicle, map);
  if (!start.ok || !session.enabled) fail('новая игра не открыла запись');
  if (char.money !== 25000 || char.level !== 1 || char.xp !== 150 || char.reputation !== 50 || char.inventory.repairKits !== 3) fail('новая игра без стартовых значений');
  if (vehicle.type !== 'bus' || vehicle.color !== '#0284c7') fail('новая игра сбросила машину и цвет');
  if (vehicle.x !== DEPOT_START.x || vehicle.health !== 100 || vehicle.speed !== 0) fail('новая игра не поставила машину в депо целой');
  if (session.peek().status !== 'ok') fail('после новой игры в ячейке ничего нет');
}

/** Автосохранение и «Продолжить» в новой вкладке (перезагрузка страницы). */
{
  const store = memoryStore();
  const first = new CareerSaveSession(ctxOf(store));
  const { vehicle, char } = world();
  first.startNew(char, vehicle, map);
  char.money = 77_000; char.level = 4; char.xp = 1900; char.reputation = 33; char.inventory = { repairKits: 7, fuelCans: 1 };
  vehicle.health = 42;
  const saved = first.persist(char, vehicle);
  if (!saved || !saved.ok) fail('автосохранение не записалось');

  const reloaded = new CareerSaveSession(ctxOf(store));
  const fresh = world();
  const resumed = reloaded.continueSave(fresh.char, fresh.vehicle, map);
  if (!resumed.ok || resumed.fromBackup) fail('«Продолжить» не нашло сохранение');
  if (fresh.char.money !== 77_000 || fresh.char.level !== 4 || fresh.char.xp !== 1900 || fresh.char.reputation !== 33
    || fresh.char.inventory.repairKits !== 7 || fresh.char.inventory.fuelCans !== 1) fail('статы не вернулись после перезагрузки');
  if (fresh.vehicle.health !== 42 || fresh.vehicle.type !== 'bus') fail('машина не вернулась');
  if (!reloaded.enabled) fail('после «Продолжить» запись закрыта');
  const again = reloaded.persist(fresh.char, fresh.vehicle);
  if (!again || !again.ok) fail('после «Продолжить» запись не идёт');
}

/** Нет сохранения, битое, из будущего: «Продолжить» отказывает, запись закрыта до «Новой игры». */
{
  for (const [label, raw, status] of [
    ['битое', '{не json', 'corrupt'],
    ['из будущего', JSON.stringify({ schema: 99, id: 'f' }), 'too-new'],
  ] as const) {
    const store = memoryStore();
    store.data.set(MAIN, raw);
    const session = new CareerSaveSession(ctxOf(store));
    const { vehicle, char } = world();
    const before = JSON.stringify(char);
    const result = session.continueSave(char, vehicle, map);
    if (result.ok || statusOf(result) !== status) fail(`${label}: «Продолжить» вернуло ${JSON.stringify(result)}`);
    if (JSON.stringify(char) !== before) fail(`${label}: неудачное «Продолжить» изменило игрока`);
    if (session.enabled || session.persist(char, vehicle) !== null) fail(`${label}: запись открыта без «Новой игры»`);
    if (store.data.get(MAIN) !== raw) fail(`${label}: сохранение изменено`);
    const fresh = session.startNew(char, vehicle, map);
    if (!fresh.ok || !session.enabled) fail(`${label}: «Новая игра» не открыла запись`);
    if (status === 'too-new' && store.data.get(BACKUP) !== raw) fail('сохранение из будущего не осталось в .bak');
  }
  const none = new CareerSaveSession(ctxOf(memoryStore()));
  const { vehicle, char } = world();
  const result = none.continueSave(char, vehicle, map);
  if (result.ok || statusOf(result) !== 'none') fail('«Продолжить» без сохранения не отказало');
}

/** Чужая вкладка: проигравшая сообщает об отказе один раз и замолкает. */
{
  const store = memoryStore();
  const tabA = new CareerSaveSession(ctxOf(store));
  const a = world();
  tabA.startNew(a.char, a.vehicle, map);
  const tabB = new CareerSaveSession(ctxOf(store));
  const b = world();
  if (!tabB.continueSave(b.char, b.vehicle, map).ok) fail('вкладка Б не продолжила');
  b.char.money = 5;
  if (!tabB.persist(b.char, b.vehicle)?.ok) fail('вкладка Б не записала');
  const lost = tabA.persist(a.char, a.vehicle);
  if (!lost || lost.ok || reasonOf(lost) !== 'conflict') fail('вкладка А не получила отказ');
  if (tabA.enabled || tabA.persist(a.char, a.vehicle) !== null) fail('вкладка А продолжила писать после отказа');
  const check = new CareerSaveSession(ctxOf(store));
  const c = world();
  check.continueSave(c.char, c.vehicle, map);
  if (c.char.money !== 5) fail('чужая запись затёрта');
}

/** Песочница закрывает запись; без хранилища игра идёт без сохранений и без исключений. */
{
  const store = memoryStore();
  const session = new CareerSaveSession(ctxOf(store));
  const { vehicle, char } = world();
  session.startNew(char, vehicle, map);
  session.stop();
  const revisionBefore = store.data.get(MAIN);
  if (session.persist(char, vehicle) !== null || store.data.get(MAIN) !== revisionBefore) fail('запись пошла после stop()');

  const offline = new CareerSaveSession(ctxOf(null));
  const w = world();
  const started = offline.startNew(w.char, w.vehicle, map);
  if (started.ok || offline.enabled || offline.persist(w.char, w.vehicle) !== null) fail('без хранилища сессия не отключилась');
  if (w.char.money !== 25000) fail('без хранилища новая игра не началась');
  if (offline.peek().status !== 'none' || offline.exportFile() !== null) fail('без хранилища нашлось сохранение');
}

/** Импорт: после него запись закрыта, «Продолжить» берёт импортированное. */
{
  const phone = memoryStore();
  const phoneSession = new CareerSaveSession(ctxOf(phone));
  const p = world();
  phoneSession.startNew(p.char, p.vehicle, map);
  p.char.money = 123_456;
  phoneSession.persist(p.char, p.vehicle);
  const file = phoneSession.exportFile();
  if (!file) fail('нет файла экспорта');

  const tablet = new CareerSaveSession(ctxOf(memoryStore()));
  const result = tablet.importFile(file!.text);
  if (!result.ok || tablet.enabled) fail('импорт не прошёл или открыл запись');
  const t = world();
  if (!tablet.continueSave(t.char, t.vehicle, map).ok || t.char.money !== 123_456) fail('после импорта «Продолжить» не вернуло деньги');
  if (tablet.importFile('мусор').ok) fail('мусор импортирован');
  if (tablet.enabled) fail('импорт оставил запись открытой: до «Продолжить» она должна быть закрыта');
}

console.log('career-session ok');
