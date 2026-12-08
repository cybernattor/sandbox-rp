// Сохранение Карьеры: что именно запоминаем и как проверяем прочитанное. Чистая
// логика без браузера (хранилище — saveStorage.ts), поэтому проверяется в Node
// (repros/career-save.repro.ts). Формат — конверт с номером схемы: когда игра
// обновится, старые сохранения мигрируют, а сохранение новее игры не трогаем.
import type { PlayerCharacter, VehicleCategory, VehicleInstance } from '../types';
import { CityMap, WORLD_SIZE } from './cityMap';
import { GameMode, MAX_REPUTATION, START_REPUTATION } from './gameMode';
import { DEPOT_START, isClearOfBuildings } from './spawn';
import { VEHICLE_CONFIGS } from './vehicleConfigs';

/** Номер схемы, которую умеет читать эта версия игры. */
export const CAREER_SCHEMA = 1;
export const DEFAULT_SLOT = 'main';
export const DEFAULT_VEHICLE: VehicleCategory = 'kamaz_dump';
export const DEFAULT_COLOR = '#f97316';
/** Ниже этого здоровья машина после загрузки не оживает: разбитая, она бы застряла без денег на ремонт. */
export const MIN_LOADED_HEALTH = 25;

/** Пределы: прочитанное из файла не выходит за них, что бы в нём ни лежало. */
export const LIMITS = {
  moneyMin: -100_000, // дно долга, см. gameMode.ts
  moneyMax: 1_000_000_000,
  xpMax: 1_000_000_000,
  levelMax: 999,
  itemMax: 999,
} as const;

export interface CareerData {
  money: number;
  xp: number;
  level: number;
  reputation: number;
  inventory: { repairKits: number; fuelCans: number };
  vehicle: {
    type: VehicleCategory;
    color: string;
    health: number;
    /** null: на мосту или в тоннеле — позицию не сохраняем, вернёмся в депо. */
    position: { x: number; y: number; angle: number } | null;
  };
}

/** Конверт: служебные поля нужны будущей синхронизации (id, revision, updatedAt). */
export interface SaveEnvelope {
  schema: number;
  id: string;
  kind: 'career';
  name: string;
  createdAt: number;
  updatedAt: number;
  revision: number;
  mode: GameMode;
  data: CareerData;
}

/** Что вкладка знает о своём сохранении: по этому ловим запись из другой вкладки. */
export interface SlotHandle {
  id: string;
  createdAt: number;
  revision: number;
}

export type ParseResult =
  | { status: 'ok'; save: SaveEnvelope }
  | { status: 'too-new'; schema: number }
  | { status: 'corrupt' };

/** Начало новой Карьеры. Деньги и опыт — прежние стартовые значения из App.tsx. */
export function defaultCareerData(type: VehicleCategory = DEFAULT_VEHICLE, color: string = DEFAULT_COLOR): CareerData {
  return {
    money: 25000,
    xp: 150,
    level: 1,
    reputation: START_REPUTATION,
    inventory: { repairKits: 3, fuelCans: 2 },
    vehicle: { type, color, health: 100, position: null },
  };
}

type CharacterStats = Pick<PlayerCharacter, 'money' | 'xp' | 'level' | 'reputation' | 'inventory'>;
type CarState = Pick<VehicleInstance, 'type' | 'color' | 'health' | 'x' | 'y' | 'angle' | 'gradeLevel'>;

/** Снимок для записи: только то, что переживает перезапуск. */
export function snapshotCareer(char: CharacterStats, vehicle: CarState): CareerData {
  const onGround = !vehicle.gradeLevel || vehicle.gradeLevel === 'ground';
  return {
    money: Math.round(char.money),
    xp: Math.round(char.xp),
    level: char.level,
    reputation: char.reputation,
    inventory: { repairKits: char.inventory.repairKits, fuelCans: char.inventory.fuelCans },
    vehicle: {
      type: vehicle.type,
      color: vehicle.color,
      health: vehicle.health,
      position: onGround ? { x: vehicle.x, y: vehicle.y, angle: vehicle.angle } : null,
    },
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Проверка данных из файла. Не число там, где нужно число, — сохранение битое
 * (null, чтобы загрузчик откатился на копию): молча подставить стартовые деньги
 * хуже, чем сказать об ошибке. Число вне пределов подрезается. Неизвестная
 * машина (удалили в новой версии) заменяется на КАМАЗ: это не повод терять прогресс.
 */
export function parseCareerData(raw: unknown): CareerData | null {
  if (!isRecord(raw) || !isRecord(raw.inventory) || !isRecord(raw.vehicle)) return null;
  const { money, xp, level, reputation } = raw;
  const { repairKits, fuelCans } = raw.inventory;
  if (![money, xp, level, reputation, repairKits, fuelCans].every(isNumber)) return null;
  const vehicle = raw.vehicle;
  if (!isNumber(vehicle.health)) return null;
  const type = typeof vehicle.type === 'string' && Object.prototype.hasOwnProperty.call(VEHICLE_CONFIGS, vehicle.type)
    ? vehicle.type as VehicleCategory
    : DEFAULT_VEHICLE;
  const color = typeof vehicle.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(vehicle.color) ? vehicle.color : DEFAULT_COLOR;
  const pos = vehicle.position;
  const position = isRecord(pos) && isNumber(pos.x) && isNumber(pos.y) && isNumber(pos.angle)
    ? { x: pos.x, y: pos.y, angle: pos.angle }
    : null;
  return {
    money: clamp(Math.round(money as number), LIMITS.moneyMin, LIMITS.moneyMax),
    xp: clamp(Math.round(xp as number), 0, LIMITS.xpMax),
    level: clamp(Math.round(level as number), 1, LIMITS.levelMax),
    reputation: clamp(reputation as number, 0, MAX_REPUTATION),
    inventory: {
      repairKits: clamp(Math.round(repairKits as number), 0, LIMITS.itemMax),
      fuelCans: clamp(Math.round(fuelCans as number), 0, LIMITS.itemMax),
    },
    vehicle: { type, color, health: clamp(vehicle.health, 0, 100), position },
  };
}

/** Шаг миграции: переводит данные схемы n в схему n + 1. */
export type Migration = (data: unknown) => unknown;
/** Пока схема одна; сюда добавляется шаг при каждом изменении формата. */
export const MIGRATIONS: Record<number, Migration> = {};

/** Разбор текста сохранения: JSON, схема, миграции, проверка данных. */
export function parseEnvelope(text: string, target: number = CAREER_SCHEMA, migrations: Record<number, Migration> = MIGRATIONS): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { status: 'corrupt' };
  }
  if (!isRecord(raw) || !Number.isInteger(raw.schema) || (raw.schema as number) < 1) return { status: 'corrupt' };
  let schema = raw.schema as number;
  if (schema > target) return { status: 'too-new', schema };
  let data: unknown = raw.data;
  while (schema < target) {
    const step = migrations[schema];
    if (!step) return { status: 'corrupt' };
    try {
      data = step(data);
    } catch {
      return { status: 'corrupt' };
    }
    schema += 1;
  }
  const parsed = parseCareerData(data);
  if (!parsed || typeof raw.id !== 'string' || raw.id.length === 0 || raw.id.length > 80) return { status: 'corrupt' };
  if (raw.kind !== 'career' || raw.mode !== 'career') return { status: 'corrupt' };
  if (![raw.createdAt, raw.updatedAt, raw.revision].every(isNumber) || (raw.revision as number) < 0) return { status: 'corrupt' };
  return {
    status: 'ok',
    save: {
      schema,
      id: raw.id,
      kind: 'career',
      name: typeof raw.name === 'string' ? raw.name.slice(0, 40) : '',
      createdAt: raw.createdAt as number,
      updatedAt: raw.updatedAt as number,
      revision: Math.floor(raw.revision as number),
      mode: 'career',
      data: parsed,
    },
  };
}

type RestorableCharacter = PlayerCharacter;
type RestorableCar = VehicleInstance;

/** Ставит позицию: сохранённая, если там нет дома, иначе депо. */
function restoredPlacement(map: CityMap, position: CareerData['vehicle']['position']) {
  const inWorld = position && position.x > 0 && position.y > 0 && position.x < WORLD_SIZE && position.y < WORLD_SIZE;
  if (inWorld && isClearOfBuildings(map, position.x, position.y)) return position;
  return { x: DEPOT_START.x, y: DEPOT_START.y, angle: DEPOT_START.angle };
}

/**
 * Применяет сохранение к живому состоянию игры: игрок снова в машине, стоит,
 * без поворотников и заноса. Идущая миссия не сохраняется, её тут и нет.
 */
export function applyCareerData(data: CareerData, char: RestorableCharacter, vehicle: RestorableCar, map: CityMap) {
  char.money = data.money;
  char.xp = data.xp;
  char.level = data.level;
  char.reputation = data.reputation;
  char.inventory = { ...data.inventory };

  const place = restoredPlacement(map, data.vehicle.position);
  vehicle.type = data.vehicle.type;
  vehicle.color = data.vehicle.color;
  vehicle.health = Math.max(MIN_LOADED_HEALTH, data.vehicle.health);
  vehicle.maxHealth = 100;
  vehicle.x = place.x;
  vehicle.y = place.y;
  vehicle.angle = place.angle;
  vehicle.speed = 0;
  vehicle.steeringAngle = 0;
  vehicle.angularVelocity = 0;
  vehicle.slideAngle = 0;
  vehicle.dazedTimer = 0;
  vehicle.turnSignal = 'none';
  vehicle.isBraking = false;
  vehicle.isReversing = false;
  vehicle.isHonking = false;
  vehicle.isSiren = false;
  vehicle.gradeLevel = undefined;
  vehicle.gradeZone = undefined;

  char.x = place.x;
  char.y = place.y;
  char.angle = place.angle;
  char.speed = 0;
  char.inVehicleId = vehicle.id;
  char.gradeLevel = undefined;
  char.gradeZone = undefined;
}

/** Краткая сводка для кнопки «Продолжить». */
export function describeSave(save: SaveEnvelope) {
  return {
    level: save.data.level,
    money: save.data.money,
    vehicle: save.data.vehicle.type,
    updatedAt: save.updatedAt,
  };
}
