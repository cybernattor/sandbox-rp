// Записи из public/audio, которые грузит движок звука. Авторы и лицензии — в
// public/audio/SOURCES.md; repros/sound-assets.repro.ts сверяет этот список с
// файлами и SOURCES.md. Громкость файлов при кодировании подогнана к прежним
// звукам (участок петли того же уровня), поэтому усиления в soundEngine не менялись.

/** Как зациклить запись: участок [start, end) секунд, шов сглаживается на fade секунд. */
export interface SampleLoop {
  start: number;
  end: number;
  fade: number;
  /**
   * Сохранить начало записи до start (атаку гудка) и зацикливать только участок
   * после него: звук играет с начала, а пока кнопка держится, крутится петля.
   */
  keepHead?: boolean;
}

export interface SampleAsset {
  file: string;
  loop?: SampleLoop;
}

export const SOUND_SAMPLES = {
  // Дизель автобуса/грузовика (kyles, CC0): ровный почти весь, края по 0,5 с срезаны.
  'truck-diesel-idle': { file: 'truck-diesel-idle.mp3', loop: { start: 0.5, end: 24.5, fade: 0.25 } },
  // Honda CR-V из салона (AndrewAlexander, CC0): провал громкости на 7–7,5 с обходим.
  'car-petrol-idle': { file: 'car-petrol-idle.mp3', loop: { start: 8, end: 14.9, fade: 0.25 } },
  // Визг шин (BigSoundBank, CC0): в начале громче, ровно на 0,6–1,45 с.
  'tire-screech': { file: 'tire-screech.mp3', loop: { start: 0.6, end: 1.45, fade: 0.15 } },
  // Гудок легковушки (DeVern, CC0): атака 0,11 с, дальше ровный тон крутится, пока держат.
  'car-horn': { file: 'car-horn.mp3', loop: { start: 0.11, end: 0.43, fade: 0.06, keepHead: true } },
  'car-door-close': { file: 'car-door-close.mp3' },
  'diesel-air-horn': { file: 'diesel-air-horn.ogg' },
  'air-brake-release': { file: 'air-brake-release.ogg' },
  'impact-thud': { file: 'impact-thud.ogg' },
  'impact-metal': { file: 'impact-metal.ogg' },
} satisfies Record<string, SampleAsset>;

export type SampleName = keyof typeof SOUND_SAMPLES;
