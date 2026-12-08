// Сессия сохранения Карьеры: что вкладка знает о ячейке и можно ли ей писать.
// Без React, поэтому весь путь «продолжить / новая игра / автосохранение /
// чужая вкладка / импорт» проверяется в Node (repros/career-session.repro.ts).
import type { PlayerCharacter, VehicleInstance } from '../types';
import { CityMap } from './cityMap';
import { DEFAULT_SLOT, SlotHandle, applyCareerData, defaultCareerData, snapshotCareer } from './careerSave';
import {
  ImportResult, LoadResult, SaveContext, WriteResult, defaultContext, exportSlot, handleOf, importSlot, loadSlot,
  startNewSlot, writeSlot,
} from './saveStorage';

export type ContinueResult =
  | { ok: true; fromBackup: boolean }
  | { ok: false; status: 'none' | 'too-new' | 'corrupt' };

/** Почему запись остановилась: показывается один раз, дальше вкладка молчит. */
export function writeFailureMessage(reason: 'conflict' | 'too-new' | 'storage'): string {
  switch (reason) {
    case 'conflict': return 'Сохранение изменено в другой вкладке: эта вкладка больше не сохраняет';
    case 'too-new': return 'Сохранение создано более новой версией игры: оно не перезаписывается';
    default: return 'Браузер не даёт сохранять: прогресс останется только в этой вкладке';
  }
}

export function importMessage(result: ImportResult): string {
  if (result.ok) return 'Сохранение загружено. Нажмите «Продолжить»';
  // Проект собирается без strict: TS не сужает результат по ok, поэтому читаем причину явно.
  switch ((result as { reason: string }).reason) {
    case 'too-big': return 'Файл слишком большой для сохранения';
    case 'too-new': return 'Сохранение создано более новой версией игры, эта его не откроет';
    case 'storage': return 'Браузер не дал записать сохранение';
    default: return 'Это не сохранение Карьеры или файл повреждён';
  }
}

export class CareerSaveSession {
  private handle: SlotHandle | null = null;
  private writable = false;

  constructor(private readonly ctx: SaveContext = defaultContext(), private readonly slot: string = DEFAULT_SLOT) {}

  /** Можно ли сейчас писать: после «Продолжить» или «Новой игры», пока не было отказа. */
  get enabled() {
    return this.writable;
  }

  /** Что лежит в ячейке — для кнопок главного меню. */
  peek(): LoadResult {
    return loadSlot(this.slot, this.ctx);
  }

  /** «Продолжить»: применяет сохранение к живому состоянию и разрешает запись. */
  continueSave(char: PlayerCharacter, vehicle: VehicleInstance, map: CityMap): ContinueResult {
    const loaded = loadSlot(this.slot, this.ctx);
    if (loaded.status !== 'ok') {
      this.writable = false;
      this.handle = null;
      return { ok: false, status: loaded.status };
    }
    applyCareerData(loaded.save.data, char, vehicle, map);
    this.handle = handleOf(loaded.save);
    this.writable = true;
    return { ok: true, fromBackup: loaded.fromBackup };
  }

  /**
   * «Новая игра» и первый запуск: стартовое состояние, машина и цвет прежние.
   * Если браузер не даёт писать, игра идёт без сохранений (enabled = false).
   */
  startNew(char: PlayerCharacter, vehicle: VehicleInstance, map: CityMap): WriteResult {
    const data = defaultCareerData(vehicle.type, vehicle.color);
    applyCareerData(data, char, vehicle, map);
    const result = startNewSlot(this.slot, data, char.name, this.ctx);
    this.writable = result.ok;
    this.handle = result.ok ? result.handle : null;
    return result;
  }

  /**
   * Автосохранение. null — писать нельзя или уже нельзя (после отказа вкладка
   * молчит, а не бьётся в чужую запись каждые 15 секунд). Отказ возвращается один раз.
   */
  persist(char: PlayerCharacter, vehicle: VehicleInstance): WriteResult | null {
    if (!this.writable) return null;
    const result = writeSlot(this.slot, snapshotCareer(char, vehicle), char.name, this.handle, this.ctx);
    if (result.ok) {
      this.handle = result.handle;
    } else {
      this.writable = false;
    }
    return result;
  }

  /** Песочница и выход из игры: запись закрыта до следующего «Продолжить» или «Новой игры». */
  stop() {
    this.writable = false;
  }

  exportFile() {
    return exportSlot(this.slot, this.ctx);
  }

  importFile(text: string): ImportResult {
    const result = importSlot(text, this.slot, this.ctx);
    // Импортированное сохранение вступает в игру только через «Продолжить».
    this.writable = false;
    return result;
  }
}
