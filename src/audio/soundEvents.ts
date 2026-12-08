// События звука, которые отдаёт симуляция. Физика не знает про Web Audio:
// она сообщает, что и где случилось, а громкость по расстоянию до слушателя
// решает игра (App.tsx). Так удар NPC на другом конце карты не звучит как свой.

export type SoundEvent =
  | { kind: 'impact'; force: number; x: number; y: number }
  | { kind: 'wood_break'; x: number; y: number }
  | { kind: 'hydrant'; x: number; y: number };

export type SoundEventSink = (event: SoundEvent) => void;
