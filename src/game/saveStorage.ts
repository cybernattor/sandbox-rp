// Хранилище сохранений в localStorage. Ключ настроек (userPreferences.ts) не
// трогаем: у игроков сбросятся настройки. Каждая ячейка (slotId) лежит под
// своим ключом, рядом копия `.bak` на случай, если основная запись побилась.
import {
  CareerData, DEFAULT_SLOT, ParseResult, SaveEnvelope, SlotHandle, CAREER_SCHEMA, parseEnvelope,
} from './careerSave';

export const SAVES_KEY_PREFIX = 'sandbox-rp.saves.v1';
/** Файл импорта крупнее — не сохранение: наши весят около 400 байт. */
export const MAX_IMPORT_CHARS = 50_000;

/** Как localStorage; в тестах подставляется простая реализация. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type LoadResult =
  | { status: 'none' }
  | { status: 'ok'; save: SaveEnvelope; fromBackup: boolean }
  | { status: 'too-new'; schema: number }
  | { status: 'corrupt' };

export type WriteResult =
  | { ok: true; handle: SlotHandle }
  // conflict: в ячейке уже другая запись (другая вкладка); too-new: там сохранение
  // новее игры, его не перезаписываем; storage: браузер не дал записать.
  | { ok: false; reason: 'conflict' | 'too-new' | 'storage' };

export interface SaveContext {
  store: KeyValueStore | null;
  now: () => number;
  newId: () => string;
}

export function browserStore(): KeyValueStore | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    // Приватный режим и строгие настройки браузера: игра работает без сохранений.
    return null;
  }
}

function randomId(): string {
  const cryptoApi = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export const defaultContext = (): SaveContext => ({ store: browserStore(), now: () => Date.now(), newId: randomId });

const mainKey = (slot: string) => `${SAVES_KEY_PREFIX}.${slot}`;
const backupKey = (slot: string) => `${SAVES_KEY_PREFIX}.${slot}.bak`;

function readText(store: KeyValueStore, key: string): string | null {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Читает ячейку. Битая основная запись откатывается на копию. Сохранение новее
 * игры возвращается как too-new: старой копией его не подменяем.
 */
export function loadSlot(slot: string = DEFAULT_SLOT, ctx: SaveContext = defaultContext()): LoadResult {
  if (!ctx.store) return { status: 'none' };
  const main = readText(ctx.store, mainKey(slot));
  const backup = readText(ctx.store, backupKey(slot));
  if (main === null && backup === null) return { status: 'none' };
  if (main !== null) {
    const parsed: ParseResult = parseEnvelope(main);
    if (parsed.status === 'ok') return { status: 'ok', save: parsed.save, fromBackup: false };
    if (parsed.status === 'too-new') return parsed;
  }
  if (backup !== null) {
    const parsed = parseEnvelope(backup);
    if (parsed.status === 'ok') return { status: 'ok', save: parsed.save, fromBackup: true };
  }
  return { status: 'corrupt' };
}

export const handleOf = (save: SaveEnvelope): SlotHandle => ({ id: save.id, createdAt: save.createdAt, revision: save.revision });

/**
 * Записывает данные. `known` — что эта вкладка знает о ячейке (после загрузки
 * или своей прошлой записи; null — вкладка ещё ничего не писала и не читала).
 * Если в ячейке теперь другая запись, это другая вкладка: не перезаписываем.
 */
export function writeSlot(
  slot: string,
  data: CareerData,
  name: string,
  known: SlotHandle | null,
  ctx: SaveContext = defaultContext(),
): WriteResult {
  const store = ctx.store;
  if (!store) return { ok: false, reason: 'storage' };
  const rawMain = readText(store, mainKey(slot));
  let stored: SaveEnvelope | null = null;
  if (rawMain !== null) {
    const parsed = parseEnvelope(rawMain);
    if (parsed.status === 'too-new') return { ok: false, reason: 'too-new' };
    if (parsed.status === 'ok') stored = parsed.save;
    // Битую основную запись не копируем в .bak: он остаётся последним целым.
  }
  if (stored && (!known || stored.id !== known.id || stored.revision !== known.revision)) {
    return { ok: false, reason: 'conflict' };
  }
  const now = ctx.now();
  const envelope: SaveEnvelope = {
    schema: CAREER_SCHEMA,
    id: stored?.id ?? known?.id ?? ctx.newId(),
    kind: 'career',
    name: name.slice(0, 40),
    createdAt: stored?.createdAt ?? known?.createdAt ?? now,
    updatedAt: now,
    revision: (stored?.revision ?? known?.revision ?? 0) + 1,
    mode: 'career',
    data,
  };
  try {
    if (stored && rawMain !== null) store.setItem(backupKey(slot), rawMain);
    store.setItem(mainKey(slot), JSON.stringify(envelope));
  } catch {
    return { ok: false, reason: 'storage' };
  }
  return { ok: true, handle: handleOf(envelope) };
}

/**
 * «Новая игра»: ячейка начинается заново (новый id, ревизия 1). Прежнее
 * сохранение остаётся в .bak до следующей записи. Другая вкладка при следующей
 * записи увидит чужой id и перестанет сохранять.
 */
export function startNewSlot(slot: string, data: CareerData, name: string, ctx: SaveContext = defaultContext()): WriteResult {
  const store = ctx.store;
  if (!store) return { ok: false, reason: 'storage' };
  const rawMain = readText(store, mainKey(slot));
  try {
    // Сохранение новее игры тоже уходит в .bak: «Новая игра» его не уничтожает.
    if (rawMain !== null && parseEnvelope(rawMain).status !== 'corrupt') store.setItem(backupKey(slot), rawMain);
    store.removeItem(mainKey(slot));
  } catch {
    return { ok: false, reason: 'storage' };
  }
  return writeSlot(slot, data, name, null, ctx);
}

export function exportSlot(slot: string = DEFAULT_SLOT, ctx: SaveContext = defaultContext()): { filename: string; text: string } | null {
  const loaded = loadSlot(slot, ctx);
  if (loaded.status !== 'ok') return null;
  const date = new Date(loaded.save.updatedAt).toISOString().slice(0, 10);
  return { filename: `sandbox-rp-career-${date}.json`, text: JSON.stringify(loaded.save, null, 2) };
}

export type ImportResult =
  | { ok: true; handle: SlotHandle; save: SaveEnvelope }
  | { ok: false; reason: 'too-big' | 'corrupt' | 'too-new' | 'storage'; schema?: number };

/**
 * Импорт файла в ячейку: проверка как у обычной загрузки. Прежнее сохранение
 * уходит в .bak. Ревизия растёт от ячейки, id берётся из файла: другие вкладки
 * увидят чужой id и не затрут импорт.
 */
export function importSlot(text: string, slot: string = DEFAULT_SLOT, ctx: SaveContext = defaultContext()): ImportResult {
  if (text.length > MAX_IMPORT_CHARS) return { ok: false, reason: 'too-big' };
  const parsed = parseEnvelope(text);
  if (parsed.status === 'corrupt') return { ok: false, reason: 'corrupt' };
  if (parsed.status === 'too-new') return { ok: false, reason: 'too-new', schema: parsed.schema };
  const store = ctx.store;
  if (!store) return { ok: false, reason: 'storage' };
  const rawMain = readText(store, mainKey(slot));
  let currentRevision = 0;
  if (rawMain !== null) {
    const current = parseEnvelope(rawMain);
    // Сохранение новее игры затирать нельзя даже импортом.
    if (current.status === 'too-new') return { ok: false, reason: 'too-new', schema: current.schema };
    if (current.status === 'ok') currentRevision = current.save.revision;
  }
  const save: SaveEnvelope = { ...parsed.save, updatedAt: ctx.now(), revision: currentRevision + 1 };
  try {
    if (rawMain !== null && parseEnvelope(rawMain).status === 'ok') store.setItem(backupKey(slot), rawMain);
    store.setItem(mainKey(slot), JSON.stringify(save));
  } catch {
    return { ok: false, reason: 'storage' };
  }
  return { ok: true, handle: handleOf(save), save };
}
