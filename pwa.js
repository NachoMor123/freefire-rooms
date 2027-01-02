(() => {
  "use strict";
  const root = document.documentElement;
  const DISMISSED_KEY = "sa.install-prompt-dismissed.v1";
  const INSTALLED_KEY = "sa.install-prompt-installed.v1";
  let deferredInstallPrompt = null;
  let installBanner = null;

  const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true || document.referrer.startsWith("android-app://");
  const userAgent = navigator.userAgent || "";
  const isAppleMobile = /iPhone|iPad|iPod/i.test(userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(userAgent);
  const isTouchMobile = window.matchMedia("(pointer: coarse)").matches &&
    window.matchMedia("(max-width: 760px)").matches;
  const shouldOfferInstall = () => (isAppleMobile || isAndroid || isTouchMobile) && !isStandalone();

  const safeGet = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const safeSet = (key, value) => { try { localStorage.setItem(key, value); } catch {} };

  function installHelpText() {
    if (isAppleMobile) {
      return "En iPhone o iPad: abrí este enlace en Safari, tocá Compartir y elegí Añadir a pantalla de inicio. Después confirmá con Añadir.";
    }
    if (isAndroid) {
      return "En Android: abrí el menú ⋮ de Chrome y elegí Instalar aplicación o Agregar a pantalla principal.";
    }
    return "Abrí el menú de tu navegador y buscá Instalar aplicación o Agregar a pantalla principal.";
  }

  function buildBanner() {
    if (installBanner || !document.body) return;
    const panel = document.createElement("section");
    panel.className = "sa-install-prompt";
    panel.setAttribute("role", "region");
    panel.setAttribute("aria-label", "Instalar Salas Argentina");

    const copy = document.createElement("div");
    copy.className = "sa-install-copy";
    const title = document.createElement("strong");
    title.textContent = "¿Querés instalar Salas Argentina?";
    const description = document.createElement("span");
    description.textContent = "Tené las salas a mano desde la pantalla de inicio.";
    copy.append(title, description);

    const installButton = document.createElement("button");
    installButton.className = "sa-install-button";
    installButton.type = "button";
    installButton.textContent = deferredInstallPrompt ? "INSTALAR" : "VER CÓMO";
    installButton.addEventListener("click", installOrExplain);

    const closeButton = document.createElement("button");
    closeButton.className = "sa-install-close";
    closeButton.type = "button";
    closeButton.textContent = "×";
    closeButton.setAttribute("aria-label", "Cerrar aviso de instalación");
    closeButton.addEventListener("click", () => {
      safeSet(DISMISSED_KEY, "1");
      panel.remove();
      installBanner = null;
    });

    const help = document.createElement("p");
    help.className = "sa-install-help";
    help.hidden = true;
    panel.append(copy, installButton, closeButton, help);
    document.body.append(panel);
    installBanner = panel;
  }

  function updateBanner() {
    if (!installBanner) return;
    const button = installBanner.querySelector(".sa-install-button");
    const description = installBanner.querySelector(".sa-install-copy span");
    if (button) button.textContent = deferredInstallPrompt ? "INSTALAR" : "VER CÓMO";
    if (description) description.textContent = deferredInstallPrompt
      ? "Instalala en tu teléfono para entrar más rápido."
      : "Agregala a tu pantalla de inicio en unos pasos.";
  }

  async function installOrExplain() {
    const help = installBanner && installBanner.querySelector(".sa-install-help");
    if (deferredInstallPrompt) {
      const promptEvent = deferredInstallPrompt;
      deferredInstallPrompt = null;
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice && choice.outcome === "accepted") {
          safeSet(INSTALLED_KEY, "1");
          if (installBanner) installBanner.remove();
          installBanner = null;
          return;
        }
      } catch (error) {
        console.warn("No se pudo abrir el aviso nativo de instalación:", error);
      }
      if (help) { help.textContent = installHelpText(); help.hidden = false; }
      updateBanner();
      return;
    }
    if (help) { help.textContent = installHelpText(); help.hidden = false; }
  }

  function showInstallBanner() {
    if (!shouldOfferInstall() || safeGet(DISMISSED_KEY) === "1" || safeGet(INSTALLED_KEY) === "1") return;
    buildBanner();
    updateBanner();
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    showInstallBanner();
  });

  window.addEventListener("appinstalled", () => {
    safeSet(INSTALLED_KEY, "1");
    if (installBanner) installBanner.remove();
    installBanner = null;
  });

  async function startApplication() {
    try {
      await import("./app.js?v=sa-app-sa-room-state-nickname-unicode-20270102-v1");
    } catch (error) {
      console.error("No se pudo iniciar Salas Argentina:", error);
      const message = document.getElementById("public-error");
      if (message) message.textContent = "No pudimos abrir la aplicación. Revisá tu conexión y recargá.";
    }
  }

  if ("serviceWorker" in navigator && window.isSecureContext) {
    const workerUrl = new URL("./service-worker.js", document.baseURI);
    const workerScope = new URL("./", document.baseURI).pathname;
    navigator.serviceWorker.register(workerUrl, { scope: workerScope, updateViaCache: "none" })
      .then(registration => registration.update().catch(() => {}))
      .catch(error => console.error("No se pudo actualizar la caché de Salas Argentina:", error));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startApplication, { once: true });
  } else {
    startApplication();
  }

  window.addEventListener("online", () => {
    root.classList.remove("app-offline");
    window.dispatchEvent(new CustomEvent("salas:online"));
  });
  window.addEventListener("offline", () => root.classList.add("app-offline"));
  window.setTimeout(showInstallBanner, 6500);
})();