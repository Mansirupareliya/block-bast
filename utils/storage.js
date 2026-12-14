let AsyncStorage = null;

try {
  // Same defensive dynamic-require pattern as audioManager.js: don't let a
  // missing native module (e.g. a dev client built before this dependency
  // was added) crash the app on startup — progress just won't be saved.
  AsyncStorage = require('@react-native-async-storage/async-storage').default;
} catch (error) {
  console.warn('AsyncStorage could not be loaded. Progress will not be saved.', error);
}

// Keys for everything persisted across app restarts. Centralized here so
// every screen reads/writes the exact same string.
export const STORAGE_KEYS = {
  BLOCKBLAST_BEST_SCORE: '@blockblast:bestScore',
  MATCHMAKER_MAX_UNLOCKED: '@matchmaker:maxUnlockedLevel',
  MATCHMAKER_BEST_SCORE: '@matchmaker:bestScore',
  BOXPUSHER_MAX_UNLOCKED: '@boxpusher:maxUnlockedLevel',
  LIGHTPATH_MAX_UNLOCKED: '@lightpath:maxUnlockedLevel',
  LIGHTPATH_STARS: '@lightpath:bestStars',
  COLORCONNECT_MAX_UNLOCKED: '@colorconnect:maxUnlockedLevel',
  COLORCONNECT_SOLVED: '@colorconnect:solved',
  // { [levelNum]: stars 1–3 } — replaces COLORCONNECT_SOLVED (old saves are
  // converted on load: 2 perfect → 3 stars, 1 solved → 2 stars).
  COLORCONNECT_STARS: '@colorconnect:stars',
  HILLCLIMB_BEST: '@hillclimb:bestDistance',
  HILLCLIMB_COINS: '@hillclimb:coins',
  HILLCLIMB_UPGRADES: '@hillclimb:upgrades',
  // { xp, daily: { lastDay, streak }, paint, owned: [paintIds], stats: { runs, totalDist, totalCoins } }
  HILLCLIMB_PROFILE: '@hillclimb:profile',
  KNITUNWIND_MAX_UNLOCKED: '@knitunwind:maxUnlockedLevel',
  KNITUNWIND_DONE: '@knitunwind:completedLevels', // [level ids]
  FAVORITES: '@hub:favorites',
  DAILY_STREAK: '@hub:dailyStreak',
  MUSIC_ENABLED: '@hub:musicEnabled',
  SFX_ENABLED: '@hub:sfxEnabled',
  VIBRATION_ENABLED: '@hub:vibrationEnabled',
  NOTIFICATIONS_ENABLED: '@hub:notificationsEnabled',
  REMINDER_PROGRESS: '@hub:reminderProgress',
  RATING_ASKED: '@hub:ratingAsked',
};

// Loads a persisted integer, falling back to `fallback` if nothing was ever
// saved, storage is unavailable, or the stored value is corrupt.
export const loadNumber = async (key, fallback = 0) => {
  if (!AsyncStorage) return fallback;
  try {
    const raw = await AsyncStorage.getItem(key);
    if (raw == null) return fallback;
    const value = Number(raw);
    return Number.isFinite(value) ? value : fallback;
  } catch (error) {
    console.log('Error loading stored value:', key, error);
    return fallback;
  }
};

// Fire-and-forget save — callers don't need to await this; a failed save
// (storage unavailable, quota, etc.) just means progress isn't persisted,
// it shouldn't block gameplay.
export const saveNumber = (key, value) => {
  if (!AsyncStorage) return;
  AsyncStorage.setItem(key, String(value)).catch((error) => {
    console.log('Error saving value:', key, error);
  });
};

// Same as loadNumber/saveNumber, for small JSON values (objects, arrays).
export const loadJSON = async (key, fallback = null) => {
  if (!AsyncStorage) return fallback;
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch (error) {
    console.log('Error loading stored value:', key, error);
    return fallback;
  }
};

export const saveJSON = (key, value) => {
  if (!AsyncStorage) return;
  AsyncStorage.setItem(key, JSON.stringify(value)).catch((error) => {
    console.log('Error saving value:', key, error);
  });
};
