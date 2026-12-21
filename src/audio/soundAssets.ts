// Записи из public/audio, которые грузит движок звука. Авторы и лицензии — в
// public/audio/SOURCES.md; repros/sound-assets.repro.ts сверяет этот список с
// файлами и SOURCES.md. Громкость файлов при кодировании подогнана к прежним
// звукам (участок петли того же уровня), поэтому усиления в soundEngine не менялись.

/**
 * Авторы записей и лицензии, ссылка в главном меню. Часть записей CC0, часть из ElevenLabs
 * (бесплатный тариф: только некоммерческое использование и ссылка на elevenlabs.io).
 */
export const SOUND_CREDITS_URL = 'https://github.com/cybernattor/sandbox-rp/blob/main/public/audio/SOURCES.md';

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
  // Дизель КАМАЗов и автобуса: холостой и под нагрузкой, движок переходит между ними по газу
  // (engineLoadMix). Обе записи сгенерированы в ElevenLabs бесшовными петлями по 8 с.
  'truck-diesel-idle': { file: 'truck-diesel-idle.mp3', loop: { start: 0.1, end: 7.9, fade: 0.25 } },
  'truck-diesel-load': { file: 'truck-diesel-load.mp3', loop: { start: 0.1, end: 7.9, fade: 0.25 } },
  // AC Cobra 427, V8 (BigSoundBank, CC0): ровный участок 12,4–19,4 с оригинала (±1 дБ, без
  // подгазов; участок 2–10 с с выстрелами владелец забраковал), срез гула <70 Гц, 700 Гц +4 дБ.
  // Громкость выровнена с дизелем в engineSampleParams (base для sport), а не в файле: иначе клипует.
  'sport-v8': { file: 'sport-v8.mp3', loop: { start: 0.2, end: 6.7, fade: 0.25 } },
  // Бензиновый холостой (ElevenLabs): срез гула <70 Гц и подъём 700 Гц, иначе не слышно на планшете.
  'car-petrol-idle': { file: 'car-petrol-idle.mp3', loop: { start: 0.1, end: 7.9, fade: 0.25 } },
  // Щелчок реле поворотника (ElevenLabs).
  'blinker-click': { file: 'blinker-click.mp3' },
  // Визг шин (BigSoundBank, CC0): в начале громче, ровно на 0,6–1,45 с.
  'tire-screech': { file: 'tire-screech.mp3', loop: { start: 0.6, end: 1.45, fade: 0.15 } },
  // Гудок легковушки (DeVern, CC0): атака 0,11 с, дальше ровный тон крутится, пока держат.
  'car-horn': { file: 'car-horn.mp3', loop: { start: 0.11, end: 0.43, fade: 0.06, keepHead: true } },
  'car-door-close': { file: 'car-door-close.mp3' },
  // Улица (ListenTonyBoy, CC0): ровный гул города ±2 дБ, в начале 0,3 с нарастания.
  'city-street': { file: 'city-street.mp3', loop: { start: 0.3, end: 22.3, fade: 0.5 } },
  'diesel-air-horn': { file: 'diesel-air-horn.mp3' },
  'air-brake-release': { file: 'air-brake-release.mp3' },
  // Авария снаружи (PauliusI, CC0): сам удар с хрустом и обломками, 2,75 с.
  'crash-heavy': { file: 'crash-heavy.mp3' },
  // Удар кузова (qubodup, CC0): короткий «кланк» для касаний и мелких ударов.
  'crash-light': { file: 'crash-light.mp3' },
} satisfies Record<string, SampleAsset>;

export type SampleName = keyof typeof SOUND_SAMPLES;
