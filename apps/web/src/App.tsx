import { useEffect, useState, type FormEvent } from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User
} from "firebase/auth";
import { auth, firebaseConfigured, firebaseConfigIssues } from "./firebase";
import { createMyProfile, getMyProfile, type PlayerProfile } from "./api";

type Mode = "signup" | "login";

function friendlyError(error: unknown): string {
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code: unknown }).code) : "";
  const messages: Record<string, string> = {
    "auth/email-already-in-use": "Ese correo ya tiene una cuenta. Iniciá sesión.",
    "auth/invalid-email": "El correo no tiene un formato válido.",
    "auth/weak-password": "La contraseña debe tener al menos 6 caracteres.",
    "auth/invalid-credential": "Correo o contraseña incorrectos.",
    "auth/too-many-requests": "Hubo demasiados intentos. Probá más tarde.",
    "auth/network-request-failed": "No hay conexión con Firebase. Revisá internet.",
    "auth/api-key-not-valid": "La API key incluida en el build no es válida. Revisá VITE_FIREBASE_API_KEY en apps/web/.env.production.local, reconstruí y volvé a desplegar Hosting."
  };
  return messages[code] ?? (error instanceof Error ? error.message : "Ocurrió un error inesperado.");
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<Mode>("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [nickname, setNickname] = useState("");
  const [gameId, setGameId] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!auth) { setLoading(false); return; }
    return onAuthStateChanged(auth, (current) => {
      setUser(current);
      setProfile(null);
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!user) { setProfile(null); return; }
      setProfileLoading(true);
      try {
        const data = await getMyProfile(user);
        if (!cancelled) { setProfile(data); setError(""); }
      } catch (err) {
        if (!cancelled) setError(friendlyError(err));
      } finally {
        if (!cancelled) setProfileLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [user]);

  async function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (mode === "signup") await createUserWithEmailAndPassword(auth, email.trim(), password);
      else await signInWithEmailAndPassword(auth, email.trim(), password);
      setPassword("");
      setNotice("Cuenta autenticada. Ahora completá tus datos de Free Fire.");
    } catch (err) {
      setError(friendlyError(err));
    } finally { setBusy(false); }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await createMyProfile(user, { nickname: nickname.trim(), gameId: gameId.trim() });
      setProfile(result.player);
      setNotice(result.created ? "¡Registro completado! Tus datos quedaron guardados." : "Tus datos ya estaban registrados.");
    } catch (err) { setError(friendlyError(err)); }
    finally { setBusy(false); }
  }

  async function logout() {
    if (!auth) return;
    await signOut(auth);
    setNickname(""); setGameId(""); setNotice(""); setError("");
  }

  if (!firebaseConfigured || !auth) {
    return <main className="shell"><section className="panel setup">
      <div className="mark">FF</div><p className="eyebrow">CONFIGURACIÓN INICIAL</p>
      <h1>FreeFire Rooms</h1>
      <p className="muted">La configuración Firebase del build no está completa o contiene valores de ejemplo.</p><ul className="config-issues">{firebaseConfigIssues.map((issue) => <li key={issue}>{issue}</li>)}</ul><p className="fine">Para producción revisá <code>apps/web/.env.production.local</code>, luego ejecutá <code>npm run build</code> y desplegá Hosting nuevamente.</p>
    </section></main>;
  }

  if (loading || profileLoading) {
    return <main className="shell"><section className="panel loading"><div className="spinner" />Conectando con FreeFire Rooms…</section></main>;
  }

  return <main className="shell">
    <header className="topbar">
      <a className="brand" href="/"><span className="mark">FF</span><span>FREEFIRE <b>ROOMS</b></span></a>
      {user && <button className="button quiet small" onClick={logout}>Cerrar sesión</button>}
    </header>

    <section className="hero">
      <div><p className="eyebrow">SALAS PRIVADAS · COMPETICIÓN</p>
        <h1>Tu próxima partida empieza <span>acá.</span></h1>
        <p className="muted">Registrá tu cuenta y vinculá tus datos de jugador para participar en las salas disponibles.</p>
      </div>
      <div className="orb" aria-hidden="true">FF</div>
    </section>

    {error && <div className="alert error" role="alert">{error}</div>}
    {notice && <div className="alert success" role="status">{notice}</div>}

    {!user ? <section className="panel form-panel">
      <div className="heading"><div><p className="eyebrow">CUENTA DE JUGADOR</p><h2>{mode === "signup" ? "Crear cuenta" : "Iniciar sesión"}</h2></div><span className="step">01 / 02</span></div>
      <form className="form" onSubmit={authenticate}>
        <label>Correo electrónico<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="tu correo" /></label>
        <label>Contraseña<input type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={6} required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mínimo 6 caracteres" /></label>
        <button className="button primary" disabled={busy}>{busy ? "Conectando…" : mode === "signup" ? "Crear mi cuenta" : "Ingresar"}</button>
      </form>
      <p className="switch">{mode === "signup" ? "¿Ya tenés una cuenta?" : "¿Todavía no tenés cuenta?"} <button className="link" onClick={() => { setMode(mode === "signup" ? "login" : "signup"); setError(""); setNotice(""); }}>{mode === "signup" ? "Iniciá sesión" : "Registrate"}</button></p>
      <p className="fine">La contraseña la administra Firebase Authentication. No se comparte con la API ni se envía por Telegram.</p>
    </section> : profile ? <section className="panel profile">
      <div className="heading"><div><p className="eyebrow">PERFIL DE JUGADOR</p><h2>Registro completado</h2></div><span className="status">Cuenta activa</span></div>
      <div className="profile-grid">
        <div><span>Correo</span><strong>{user.email ?? "—"}</strong></div>
        <div><span>Nickname de Free Fire</span><strong>{profile.nickname}</strong></div>
        <div><span>ID de Free Fire</span><strong>{profile.gameId}</strong></div>
      </div>
      <p className="muted small">Tu cuenta y tus datos de jugador ya están vinculados. La inscripción a una sala se habilitará cuando se publique la disponibilidad.</p>
    </section> : <section className="panel form-panel">
      <div className="heading"><div><p className="eyebrow">DATOS DEL JUEGO</p><h2>Vinculá tu jugador</h2></div><span className="step">02 / 02</span></div>
      <form className="form" onSubmit={saveProfile}>
        <label>Nickname exacto<input required minLength={2} maxLength={32} value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder="Tu nombre dentro del juego" /></label>
        <label>ID de Free Fire<input required inputMode="numeric" minLength={5} maxLength={20} pattern="[0-9]{5,20}" value={gameId} onChange={(e) => setGameId(e.target.value.replace(/\D/g, ""))} placeholder="Tu ID numérica" /></label>
        <button className="button primary" disabled={busy}>{busy ? "Guardando…" : "Completar registro"}</button>
      </form>
      <p className="fine">Revisá que el ID y el nickname coincidan con tu perfil real de Free Fire.</p>
    </section>}

    <footer className="footer"><span>FREEFIRE ROOMS</span><span>Acceso seguro · Datos protegidos</span></footer>
  </main>;
}
