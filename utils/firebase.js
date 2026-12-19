import { Image } from 'react-native';
import { initializeApp, getApps } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { firebaseConfig } from './firebaseConfig';

// expo-three's browser polyfill installs a global `Image` that forwards its
// `src` to React Native's Image.getSize. Firestore's webchannel closes
// connections with an image beacon (`new Image().src = <Uri object>`), and
// getSize only accepts a string, so it threw "Expected argument 0 of method
// getSize to be a string, but got an object". Coerce the URI to a string.
if (!Image.getSize.__stringifiesUri) {
  const originalGetSize = Image.getSize;
  Image.getSize = (uri, ...rest) =>
    originalGetSize(typeof uri === 'string' ? uri : String(uri), ...rest);
  Image.getSize.__stringifiesUri = true;
}

// True once utils/firebaseConfig.js has been filled in with a real project.
// Every leaderboard call checks this first so a not-yet-configured project
// degrades to "leaderboard unavailable" instead of throwing at startup.
export const isFirebaseConfigured = firebaseConfig.apiKey !== 'YOUR_API_KEY';

const app = isFirebaseConfigured
  ? (getApps().length ? getApps()[0] : initializeApp(firebaseConfig))
  : null;

// No Authentication of any kind — players are identified only by a random
// device id generated locally (see utils/playerIdentity.js). Firestore is
// used directly with open rules scoped by field shape (utils/firestore.rules).
export const db = isFirebaseConfigured ? getFirestore(app) : null;
