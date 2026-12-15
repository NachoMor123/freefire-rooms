import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() ?? "",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() ?? "",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() ?? "",
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() ?? ""
};

export const firebaseConfigIssues: string[] = [];

if (!config.apiKey) {
  firebaseConfigIssues.push("Falta VITE_FIREBASE_API_KEY.");
} else if (!config.apiKey.startsWith("AIza") || config.apiKey.length < 30) {
  firebaseConfigIssues.push("VITE_FIREBASE_API_KEY no parece una API key válida de Firebase. Copiá el campo apiKey de la app web en Firebase Console.");
}
if (!config.authDomain || config.authDomain.includes("replace-me")) {
  firebaseConfigIssues.push("Falta VITE_FIREBASE_AUTH_DOMAIN.");
}
if (!config.projectId || config.projectId.includes("replace-me")) {
  firebaseConfigIssues.push("Falta VITE_FIREBASE_PROJECT_ID.");
}
if (!config.appId || config.appId.includes("replace-me")) {
  firebaseConfigIssues.push("Falta VITE_FIREBASE_APP_ID.");
}

export const firebaseConfigured = firebaseConfigIssues.length === 0;
const app = firebaseConfigured ? initializeApp(config) : null;
export const auth = app ? getAuth(app) : null;
