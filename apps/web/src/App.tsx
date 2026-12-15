import { useEffect, useState, type FormEvent } from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User
} from "firebase/auth";
import { auth, firebaseConfigured, firebaseConfigIssues } from "./firebase";
import {
  createAdminRoom,
  createMyProfile,
  getAdminAccess,
  getAdminOverview,
  getAdminPlayers,
  getAdminRooms,
  getMyProfile,
  updateAdminRoomStatus,
  type AdminOverview,
  type AdminPlayer,
  type AdminRoom,
  type PlayerProfile
} from "./api";

type Mode = "signup" | "login";
const isAdminRoute = window.location.pathname.replace(/\/+$/, "") === "/admin";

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

function formatArs(value: number): string {
  return "$" + value.toLocaleString("es-AR");
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString("es-AR", {
    dateStyle: "short",
    timeStyle: "short"
  });
}

function AdminDashboard({ user, onLogout }: { user: User; onLogout: () => Promise<void> }) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [rooms, setRooms] = useState<AdminRoom[]>([]);
  const [players, setPlayers] = useState<AdminPlayer[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [saving, setSaving] = useState(false);
  const [roomName, setRoomName] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [entryFee, setEntryFee] = useState("1400");
  const [reward, setReward] = useState("1000");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function refresh() {
    setLoadingData(true);
    setError("");
    try {
      const [nextOverview, nextRooms, nextPlayers] = await Promise.all([
        getAdminOverview(user),
        getAdminRooms(user),
        getAdminPlayers(user)
      ]);
      setOverview(nextOverview);
      setRooms(nextRooms);
      setPlayers(nextPlayers);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setLoadingData(false);
    }
  }

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [nextOverview, nextRooms, nextPlayers] = await Promise.all([
          getAdminOverview(user),
          getAdminRooms(user),
          getAdminPlayers(user)
        ]);
        if (active) {
          setOverview(nextOverview);
          setRooms(nextRooms);
          setPlayers(nextPlayers);
        }
      } catch (err) {
        if (active) setError(friendlyError(err));
      } finally {
        if (active) setLoadingData(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [user]);

  async function submitRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const date = new Date(startsAt);
      if (!Number.isFinite(date.getTime())) throw new Error("Ingresá una fecha y hora válidas.");
      await createAdminRoom(user, {
        name: roomName.trim(),
        startsAt: date.toISOString(),
        entryFeeArs: Number(entryFee),
        rewardPerKillArs: Number(reward)
      });
      setRoomName("");
      setStartsAt("");
      setNotice("Sala creada con 48 lugares. Quedó en borrador; todavía no recibe inscripciones.");
      await refresh();
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setSaving(false);
    }
  }

  async function toggleRoom(room: AdminRoom) {
    const nextStatus = room.status === "open" ? "closed" : "open";
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await updateAdminRoomStatus(user, room.id, nextStatus);
      setNotice(nextStatus === "open" ? "Inscripciones abiertas." : "Inscripciones cerradas.");
      await refresh();
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setSaving(false);
    }
  }

  return <main className="shell admin-shell">
    <header className="topbar">
      <a className="brand" href="/"><span className="mark">FF</span><span>FREEFIRE <b>ROOMS</b></span></a>
      <div className="admin-header-actions">
        <span className="admin-user">{user.email}</span>
        <button className="button quiet small" onClick={() => void onLogout()}>Cerrar sesión</button>
      </div>
    </header>

    <section className="admin-heading">
      <div>
        <p className="eyebrow">CENTRO DE CONTROL</p>
        <h1>Administración <span>de salas.</span></h1>
        <p className="muted">Gestioná torneos, cupos y jugadores desde un solo lugar.</p>
      </div>
      <span className="admin-secure"><span /> Acceso administrativo verificado</span>
    </section>

    {error && <div className="alert error" role="alert">{error}</div>}
    {notice && <div className="alert success" role="status">{notice}</div>}

    <section className="admin-stats">
      <article className="admin-stat"><span>Jugadores</span><strong>{overview?.players ?? "—"}</strong></article>
      <article className="admin-stat"><span>Salas creadas</span><strong>{overview?.rooms ?? "—"}</strong></article>
      <article className="admin-stat"><span>Salas abiertas</span><strong>{overview?.openRooms ?? "—"}</strong></article>
      <article className="admin-stat"><span>Inscripciones</span><strong>{overview?.registrations ?? "—"}</strong></article>
      <article className="admin-stat"><span>Pagos aprobados</span><strong>{overview?.paidRegistrations ?? "—"}</strong></article>
    </section>

    <section className="panel admin-panel">
      <div className="heading">
        <div><p className="eyebrow">CONFIGURACIÓN DEL TORNEO</p><h2>Crear una sala</h2></div>
        <span className="step">48 LUGARES</span>
      </div>
      <form className="form admin-room-form" onSubmit={submitRoom}>
        <label>Nombre de la sala<input required minLength={3} maxLength={80} value={roomName} onChange={(event) => setRoomName(event.target.value)} placeholder="Ej.: Torneo nocturno #01" /></label>
        <label>Fecha y hora<input type="datetime-local" required value={startsAt} onChange={(event) => setStartsAt(event.target.value)} /></label>
        <div className="admin-form-pair">
          <label>Inscripción (ARS)<input type="number" min="0" max="100000000" step="1" required value={entryFee} onChange={(event) => setEntryFee(event.target.value)} /></label>
          <label>Premio por kill (ARS)<input type="number" min="0" max="100000000" step="1" required value={reward} onChange={(event) => setReward(event.target.value)} /></label>
        </div>
        <button className="button primary" disabled={saving}>{saving ? "Guardando…" : "Crear sala y generar 48 lugares"}</button>
      </form>
      <p className="fine">La sala se crea en borrador. Crear la sala no cobra ni reserva jugadores; el sistema de inscripciones y pagos se implementará en etapas posteriores.</p>
    </section>

    <section className="panel admin-panel">
      <div className="heading">
        <div><p className="eyebrow">OPERACIÓN</p><h2>Salas</h2></div>
        <button className="button quiet small" onClick={() => void refresh()} disabled={loadingData}>Actualizar</button>
      </div>
      {loadingData ? <p className="muted">Cargando salas…</p> : rooms.length === 0 ? <p className="muted">Todavía no hay salas creadas. Usá el formulario anterior para crear la primera.</p> :
        <div className="admin-table-wrap"><table className="admin-table">
          <thead><tr><th>Sala</th><th>Fecha</th><th>Estado</th><th>Lugares</th><th>Inscripción</th><th>Kill</th><th>Acción</th></tr></thead>
          <tbody>{rooms.map((room) => <tr key={room.id}>
            <td><strong>{room.name}</strong><small>{room.id.slice(0, 8)}</small></td>
            <td>{formatDate(room.startsAt)}</td>
            <td><span className={"room-status " + room.status}>{room.status}</span></td>
            <td>{room.paidSeats}/48 pagos<br /><small>{room.availableSeats} disponibles</small></td>
            <td>{formatArs(room.entryFeeArs)}</td>
            <td>{formatArs(room.rewardPerKillArs)}</td>
            <td>{room.status === "finished" || room.status === "cancelled" ? "Finalizada" :
              <button className="button quiet small" disabled={saving} onClick={() => void toggleRoom(room)}>{room.status === "open" ? "Cerrar" : "Abrir"}</button>}</td>
          </tr>)}</tbody>
        </table></div>}
    </section>

    <section className="panel admin-panel">
      <div className="heading"><div><p className="eyebrow">BASE DE JUGADORES</p><h2>Jugadores registrados</h2></div><span className="step">{players.length} MOSTRADOS</span></div>
      {loadingData ? <p className="muted">Cargando jugadores…</p> : players.length === 0 ? <p className="muted">Todavía no hay jugadores registrados.</p> :
        <div className="admin-table-wrap"><table className="admin-table">
          <thead><tr><th>Jugador</th><th>Correo</th><th>ID Free Fire</th><th>Registro</th></tr></thead>
          <tbody>{players.map((player) => <tr key={player.gameId}>
            <td><strong>{player.nickname}</strong></td><td>{player.email}</td><td>{player.gameId}</td><td>{formatDate(player.createdAt)}</td>
          </tr>)}</tbody>
        </table></div>}
    </section>

    <footer className="footer"><a href="/">FREEFIRE ROOMS · VOLVER A JUGADORES</a><span>Panel protegido por autorización en D1</span></footer>
  </main>;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminAccess, setAdminAccess] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<Mode>(isAdminRoute ? "login" : "signup");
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
      setAdminAccess(null);
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!user || isAdminRoute) { setProfile(null); setProfileLoading(false); return; }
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

  useEffect(() => {
    let cancelled = false;
    async function checkAdmin() {
      if (!isAdminRoute || !user) { setAdminAccess(null); setAdminLoading(false); return; }
      setAdminLoading(true);
      try {
        const result = await getAdminAccess(user);
        if (!cancelled) setAdminAccess(result.admin);
      } catch {
        if (!cancelled) setAdminAccess(false);
      } finally {
        if (!cancelled) setAdminLoading(false);
      }
    }
    void checkAdmin();
    return () => { cancelled = true; };
  }, [user]);

  async function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (mode === "signup" && !isAdminRoute) {
        await createUserWithEmailAndPassword(auth, email.trim(), password);
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
      setPassword("");
      setNotice(isAdminRoute ? "Sesión iniciada. Verificando permisos administrativos…" : "Cuenta autenticada. Ahora completá tus datos de Free Fire.");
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

  if (loading || (!isAdminRoute && profileLoading) || (isAdminRoute && user && adminLoading)) {
    return <main className="shell"><section className="panel loading"><div className="spinner" />Conectando con FreeFire Rooms…</section></main>;
  }

  if (isAdminRoute && user && adminAccess === true) {
    return <AdminDashboard user={user} onLogout={logout} />;
  }

  if (isAdminRoute && user && adminAccess === false) {
    return <main className="shell">
      <header className="topbar"><a className="brand" href="/"><span className="mark">FF</span><span>FREEFIRE <b>ROOMS</b></span></a>
        <button className="button quiet small" onClick={() => void logout()}>Cerrar sesión</button>
      </header>
      <section className="panel form-panel admin-denied">
        <p className="eyebrow">ÁREA RESTRINGIDA</p>
        <h2>Esta cuenta no es administradora.</h2>
        <p className="muted">El acceso al panel se concede manualmente. Tu UID de Firebase es:</p>
        <code className="uid-code">{user.uid}</code>
        <p className="fine">No compartas tu contraseña ni tokens. El UID no es una contraseña; sirve para autorizar tu cuenta desde la base de datos.</p>
      </section>
    </main>;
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

    <footer className="footer"><span>FREEFIRE ROOMS</span><span><a href="/admin">Acceso administrativo</a> · Acceso seguro</span></footer>
  </main>;
}
