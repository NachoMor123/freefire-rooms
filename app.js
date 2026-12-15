const STORAGE_KEY = "salas-argentina.room-config.v1";
const DEFAULT_START_HOUR = 21; // Horario de referencia; se cambia desde Administración.

function toLocalDateTimeValue(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) +
    "T" + pad(date.getHours()) + ":" + pad(date.getMinutes());
}

function nextReferenceStart() {
  const now = new Date();
  const next = new Date(now);
  next.setHours(DEFAULT_START_HOUR, 0, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return toLocalDateTimeValue(next);
}

/**
 * Modelo de dominio: representa la configuración visible de la próxima sala.
 * La persistencia local es temporal; luego se reemplaza por Firestore.
 */
class RoomConfig {
  constructor(data = {}) {
    this.startAt = typeof data.startAt === "string" && data.startAt
      ? data.startAt
      : nextReferenceStart();
    this.roomId = typeof data.roomId === "string" ? data.roomId.trim() : "";
    this.roomPassword = typeof data.roomPassword === "string" ? data.roomPassword.trim() : "";
  }

  isScheduled() {
    return Number.isFinite(new Date(this.startAt).getTime());
  }

  hasCredentials() {
    return Boolean(this.roomId && this.roomPassword);
  }

  toJSON() {
    return {
      startAt: this.startAt,
      roomId: this.roomId,
      roomPassword: this.roomPassword
    };
  }
}

/** Repositorio local para prototipado. No sincroniza datos entre dispositivos. */
class LocalRoomRepository {
  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return new RoomConfig(raw ? JSON.parse(raw) : {});
    } catch (error) {
      console.warn("No se pudo leer la configuración local de la sala.", error);
      return new RoomConfig();
    }
  }

  save(config) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config.toJSON()));
      return true;
    } catch (error) {
      console.error("No se pudo guardar la configuración local.", error);
      return false;
    }
  }

  reset() {
    try {
      localStorage.removeItem(STORAGE_KEY);
      return true;
    } catch (error) {
      console.error("No se pudo restablecer la configuración local.", error);
      return false;
    }
  }
}

/** Servicio de aplicación: valida y actualiza la configuración de sala. */
class RoomService {
  constructor(repository) {
    this.repository = repository;
    this.config = this.repository.load();
  }

  getConfig() {
    return this.config;
  }

  update(data) {
    const nextConfig = new RoomConfig(data);
    if (!nextConfig.isScheduled()) {
      throw new Error("Revisá la fecha y la hora de la próxima sala.");
    }
    if (!this.repository.save(nextConfig)) {
      throw new Error("El navegador no permitió guardar los cambios.");
    }
    this.config = nextConfig;
    return this.config;
  }

  reset() {
    this.repository.reset();
    this.config = this.repository.load();
    return this.config;
  }
}

/** Vista especializada para la cuenta regresiva. */
class CountdownView {
  constructor(service, elements) {
    this.service = service;
    this.elements = elements;
    this.intervalId = null;
  }

  start() {
    this.render();
    this.intervalId = window.setInterval(() => this.render(), 1000);
  }

  render() {
    const config = this.service.getConfig();
    const target = new Date(config.startAt).getTime();
    const now = Date.now();

    if (!Number.isFinite(target)) {
      this.setTime("--", "--", "--");
      this.elements.date.textContent = "HORARIO A CONFIGURAR";
      return;
    }

    const remaining = Math.max(0, target - now);
    const totalSeconds = Math.floor(remaining / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    this.setTime(
      String(hours).padStart(2, "0"),
      String(minutes).padStart(2, "0"),
      String(seconds).padStart(2, "0")
    );

    this.elements.date.textContent = new Intl.DateTimeFormat("es-AR", {
      weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit"
    }).format(new Date(target)).toUpperCase();

    const isLive = remaining === 0;
    this.elements.status.textContent = isLive ? "SALA EN CURSO" : "SALA ABIERTA";
  }

  setTime(hours, minutes, seconds) {
    this.elements.hours.textContent = hours;
    this.elements.minutes.textContent = minutes;
    this.elements.seconds.textContent = seconds;
  }
}

/** Controlador principal: conecta las vistas con los servicios. */
class SalasArgentinaApp {
  constructor(documentRef = document) {
    this.document = documentRef;
    this.service = new RoomService(new LocalRoomRepository());
    this.toastTimer = null;
    this.elements = this.collectElements();
    this.countdown = new CountdownView(this.service, {
      hours: this.elements.countHours,
      minutes: this.elements.countMinutes,
      seconds: this.elements.countSeconds,
      date: this.elements.nextRoomDate,
      status: this.elements.cardStatus
    });
  }

  collectElements() {
    const byId = (id) => this.document.getElementById(id);
    return {
      homeScreen: byId("home-screen"),
      roomScreen: byId("room-screen"),
      joinButton: byId("join-room-button"),
      backButton: byId("back-home-button"),
      adminDialog: byId("admin-dialog"),
      adminForm: byId("admin-form"),
      adminStartAt: byId("admin-start-at"),
      adminRoomId: byId("admin-room-id"),
      adminRoomPassword: byId("admin-room-password"),
      closeAdminButton: byId("close-admin-button"),
      resetAdminButton: byId("reset-admin-button"),
      countHours: byId("count-hours"),
      countMinutes: byId("count-minutes"),
      countSeconds: byId("count-seconds"),
      nextRoomDate: byId("next-room-date"),
      cardStatus: byId("card-status"),
      roomIdValue: byId("room-id-value"),
      roomPasswordValue: byId("room-password-value"),
      roomPendingMessage: byId("room-pending-message"),
      toast: byId("toast"),
      currentYear: byId("current-year")
    };
  }

  init() {
    this.bindEvents();
    this.elements.currentYear.textContent = String(new Date().getFullYear());
    this.applyRoomConfig();
    this.countdown.start();
  }

  bindEvents() {
    this.elements.joinButton.addEventListener("click", () => this.showRoom());
    this.elements.backButton.addEventListener("click", () => this.showHome());

    this.document.querySelectorAll("[data-open-admin]").forEach((button) => {
      button.addEventListener("click", () => this.openAdmin());
    });

    this.elements.closeAdminButton.addEventListener("click", () => this.closeAdmin());
    this.elements.adminDialog.addEventListener("click", (event) => {
      if (event.target === this.elements.adminDialog) this.closeAdmin();
    });
    this.elements.adminForm.addEventListener("submit", (event) => this.saveAdminForm(event));
    this.elements.resetAdminButton.addEventListener("click", () => this.resetAdminForm());

    this.document.querySelectorAll("[data-copy]").forEach((button) => {
      button.addEventListener("click", () => this.copyRoomValue(button.dataset.copy));
    });
  }

  showRoom() {
    this.elements.homeScreen.classList.remove("is-active");
    this.elements.homeScreen.hidden = true;
    this.elements.roomScreen.hidden = false;
    this.elements.roomScreen.classList.add("is-active");
    window.scrollTo({ top: 0, behavior: "smooth" });
    this.applyRoomConfig();
  }

  showHome() {
    this.elements.roomScreen.classList.remove("is-active");
    this.elements.roomScreen.hidden = true;
    this.elements.homeScreen.hidden = false;
    this.elements.homeScreen.classList.add("is-active");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  openAdmin() {
    const config = this.service.getConfig();
    this.elements.adminStartAt.value = config.startAt;
    this.elements.adminRoomId.value = config.roomId;
    this.elements.adminRoomPassword.value = config.roomPassword;
    if (!this.elements.adminDialog.open) this.elements.adminDialog.showModal();
  }

  closeAdmin() {
    if (this.elements.adminDialog.open) this.elements.adminDialog.close();
  }

  saveAdminForm(event) {
    event.preventDefault();
    try {
      this.service.update({
        startAt: this.elements.adminStartAt.value,
        roomId: this.elements.adminRoomId.value,
        roomPassword: this.elements.adminRoomPassword.value
      });
      this.applyRoomConfig();
      this.countdown.render();
      this.closeAdmin();
      this.showToast("Cambios guardados en este navegador.");
    } catch (error) {
      this.showToast(error.message || "No se pudieron guardar los cambios.");
    }
  }

  resetAdminForm() {
    this.service.reset();
    this.applyRoomConfig();
    this.countdown.render();
    this.openAdmin();
    this.showToast("Configuración de demostración restablecida.");
  }

  applyRoomConfig() {
    const config = this.service.getConfig();
    const ready = config.hasCredentials();

    this.elements.roomIdValue.textContent = config.roomId || "A CONFIRMAR";
    this.elements.roomPasswordValue.textContent = config.roomPassword || "A CONFIRMAR";

    this.document.querySelectorAll('[data-copy="roomId"]').forEach((button) => {
      button.disabled = !config.roomId;
    });
    this.document.querySelectorAll('[data-copy="roomPassword"]').forEach((button) => {
      button.disabled = !config.roomPassword;
    });

    this.elements.roomPendingMessage.hidden = ready;
    if (ready) {
      this.elements.roomPendingMessage.innerHTML =
        '<span class="pending-icon">✓</span><span>Datos cargados para esta vista previa. En la versión conectada, el administrador los publicará para todos los jugadores.</span>';
    } else {
      this.elements.roomPendingMessage.innerHTML =
        '<span class="pending-icon">⌁</span><span>Los datos de acceso se mostrarán acá cuando la sala esté configurada.</span>';
    }
  }

  async copyRoomValue(key) {
    const config = this.service.getConfig();
    const value = key === "roomId" ? config.roomId : config.roomPassword;
    if (!value) return;

    try {
      await navigator.clipboard.writeText(value);
      this.showToast(key === "roomId" ? "ID copiada." : "Contraseña copiada.");
    } catch (error) {
      this.showToast("No se pudo copiar automáticamente. Seleccioná el dato y copialo.");
    }
  }

  showToast(message) {
    this.elements.toast.textContent = message;
    this.elements.toast.classList.add("is-visible");
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.elements.toast.classList.remove("is-visible");
    }, 2600);
  }
}

const app = new SalasArgentinaApp();
app.init();
