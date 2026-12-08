import {
  loadUserPreferences,
  saveUserPreferences,
  USER_PREFERENCES_STORAGE_KEY,
} from '../src/game/userPreferences';

const data = new Map<string, string>();
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
    },
  },
});

if (loadUserPreferences().muted) throw new Error('New players must start with audio enabled');
saveUserPreferences({
  muted: true,
  zoom: 1.25,
  isNight: true,
  playerName: 'Водитель',
  roomId: 'урал',
  vehicleType: 'kamaz_flatbed',
  vehicleColor: '#0284c7',
});
const restored = loadUserPreferences();
if (!restored.muted || restored.zoom !== 1.25 || !restored.isNight || restored.playerName !== 'Водитель' || restored.roomId !== 'урал' || restored.vehicleType !== 'kamaz_flatbed') {
  throw new Error('Saved preferences were not restored');
}

data.set(USER_PREFERENCES_STORAGE_KEY, '{bad json');
if (loadUserPreferences().muted) throw new Error('Malformed stored preferences must fall back to safe defaults');

// Громкость по шинам живёт в том же ключе: старые сохранения без неё получают
// по 100%, свои значения переживают перезагрузку, мусор не ломает звук.
data.set(USER_PREFERENCES_STORAGE_KEY, JSON.stringify({ muted: false, volume: 0.7, zoom: 1, isNight: false }));
const legacy = loadUserPreferences();
if (legacy.volume !== 0.7 || JSON.stringify(legacy.soundMix) !== JSON.stringify({ engine: 1, effects: 1, ambience: 1, interface: 1 })) {
  throw new Error(`Old saved preferences lost volume or got a broken sound mix: ${JSON.stringify(legacy)}`);
}
saveUserPreferences({ ...legacy, soundMix: { engine: 0.25, effects: 0.6, ambience: 0.4, interface: 0 } });
const mixed = loadUserPreferences().soundMix;
if (mixed?.engine !== 0.25 || mixed.effects !== 0.6 || mixed.ambience !== 0.4 || mixed.interface !== 0) throw new Error(`Sound mix was not restored: ${JSON.stringify(mixed)}`);
data.set(USER_PREFERENCES_STORAGE_KEY, JSON.stringify({ muted: false, zoom: 1, isNight: false, soundMix: { engine: 7, effects: 'громко', interface: -1 } }));
const junk = loadUserPreferences().soundMix;
if (junk?.engine !== 1 || junk.effects !== 1 || junk.interface !== 0) throw new Error(`Junk sound mix was not clamped: ${JSON.stringify(junk)}`);

console.log('user-preferences: OK - mute preference survives reload and malformed storage is safe');
