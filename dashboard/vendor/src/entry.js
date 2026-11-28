// Só o que o dashboard usa do Firebase. O pacote vendor/firebase.js é gerado daqui por `npm run vendor`.
export { initializeApp } from "firebase/app";
export { getAuth, signInAnonymously } from "firebase/auth";
export { getDatabase, ref, onValue, set, push, get, query, orderByKey, startAt, limitToLast, serverTimestamp } from "firebase/database";
