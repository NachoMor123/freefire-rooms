(() => {
  "use strict";

  const root = document.documentElement;
  const gate = document.getElementById("pwa-install-gate");
  const button = document.getElementById("pwa-install-button");
  const status = document.getElementById("pwa-status");
  const instructions = document.getElementById("pwa-instructions");
  const instructionsTitle = document.getElementById("pwa-instructions-title");
  const instructionsCopy = document.getElementById("pwa-instructions-copy");

  if (!gate || !button) return;

  let deferredInstallPrompt = null;
  let installRequested = false;

  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(navigator.userAgent);

  function isStandalone() {
    try {
      return window.matchMedia("(display-mode: standalone)").matches ||
        window.matchMedia("(display-mode: minimal-ui)").matches ||
        navigator.standalone === true;
    } catch (error) {
      return navigator.standalone === true;
    }
  }

  let appModulePromise = null;

  function startApplication() {
    if (appModulePromise) return appModulePromise;
    appModulePromise = import("./app.js?v=salas-app-20261220-registration-window2").catch((error) => {
      console.error("No se pudo iniciar Salas Argentina:", error);
      root.classList.add("pwa-install-required");
      gate.hidden = false;
      const gateTitle = document.getElementById("pwa-gate-title");
      const intro = document.querySelector(".pwa-gate-intro");
      if (gateTitle) gateTitle.textContent = "NO SE PUDO ABRIR";
      if (intro) intro.textContent = "No pudimos cargar la aplicación. Revisá tu conexión y volvé a intentarlo.";
      button.disabled = false;
      button.innerHTML = "<span>VOLVER A INTENTAR</span><span aria-hidden='true'>↻</span>";
      button.addEventListener("click", () => window.location.reload(), {once:true});
      appModulePromise = null;
    });
    return appModulePromise;
  }

  function enterApp() {
    root.classList.remove("pwa-install-required");
    gate.hidden = true;
    startApplication();
  }

  function setStatus(message) {
    if (status) status.textContent = message || "";
  }

  function platformInstructions() {
    if (isIOS) {
      return {
        title: "INSTALAR EN IPHONE O IPAD",
        text: "Esta instalación se hace desde Safari. Tocá Compartir (el cuadrado con la flecha), elegí “Agregar a pantalla de inicio” y después tocá “Agregar”. Si no aparece, revisá las opciones del menú."
      };
    }
    if (isAndroid) {
      return {
        title: "INSTALAR EN ANDROID",
        text: "Abrí esta página en Google Chrome. Tocá “Instalar” cuando aparezca el aviso. Si no aparece, abrí el menú ⋮ de Chrome y elegí “Instalar aplicación” o “Agregar a pantalla principal”."
      };
    }
    if (/windows|macintosh|mac os x|linux/i.test(navigator.userAgent)) {
      return {
        title: "INSTALAR EN ESTA COMPUTADORA",
        text: "En Chrome o Edge, usá el ícono de instalación que aparece en la barra de direcciones, o abrí el menú ⋮ y elegí “Instalar Salas Argentina”."
      };
    }
    return {
      title: "INSTALAR SALAS ARGENTINA",
      text: "Abrí la página en un navegador compatible. Buscá “Instalar aplicación” o “Agregar a pantalla de inicio” en el menú del navegador y confirmá."
    };
  }

  function showInstructions() {
    const info = platformInstructions();
    if (instructionsTitle) instructionsTitle.textContent = info.title;
    if (instructionsCopy) instructionsCopy.textContent = info.text;
    if (instructions) instructions.hidden = false;
    button.disabled = false;
    button.innerHTML = "<span>VER LOS PASOS DE INSTALACIÓN</span><span aria-hidden='true'>↓</span>";
    setStatus("La aplicación se habilita cuando la abras desde el icono instalado.");
  }

  if (isStandalone()) {
    enterApp();
  } else {
    root.classList.add("pwa-install-required");
    gate.hidden = false;

    button.addEventListener("click", async () => {
      if (isStandalone()) {
        enterApp();
        return;
      }

      if (!deferredInstallPrompt) {
        showInstructions();
        return;
      }

      const prompt = deferredInstallPrompt;
      deferredInstallPrompt = null;
      button.disabled = true;
      button.textContent = "ABRIENDO INSTALACIÓN...";
      setStatus("Confirmá la instalación en la ventana del navegador.");

      try {
        await prompt.prompt();
        const choice = await prompt.userChoice;
        if (choice && choice.outcome === "accepted") {
          installRequested = true;
          button.textContent = "ABRÍ DESDE EL ICONO";
          setStatus("Solicitud aceptada. Cerrá esta pestaña y abrí Salas Argentina desde el nuevo icono para entrar.");
        } else {
          button.disabled = false;
          button.innerHTML = "<span>INSTALAR SALAS ARGENTINA</span><span aria-hidden='true'>↓</span>";
          setStatus("No se instaló. Podés volver a intentarlo desde este botón.");
        }
      } catch (error) {
        console.error("No se pudo abrir la instalación:", error);
        button.disabled = false;
        setStatus("No pudimos abrir la instalación automática. Te mostramos los pasos manuales.");
        showInstructions();
      }
    });

    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      if (isStandalone() || installRequested) return;
      deferredInstallPrompt = event;
      if (instructions) instructions.hidden = true;
      button.disabled = false;
      button.innerHTML = "<span>INSTALAR SALAS ARGENTINA</span><span aria-hidden='true'>↓</span>";
      setStatus("Tu dispositivo permite instalarla directamente desde este botón.");
    });

    window.addEventListener("appinstalled", () => {
      installRequested = true;
      button.disabled = true;
      button.textContent = "ABRÍ DESDE EL ICONO";
      setStatus("Cerrá esta pestaña y abrí Salas Argentina desde el icono que se agregó a tu dispositivo.");
    });
  }

  window.addEventListener("online", () => {
    if (!isStandalone()) setStatus("Conexión restablecida. Ya podés completar la instalación.");
  });
  window.addEventListener("offline", () => {
    if (!isStandalone()) setStatus("Necesitás conexión a internet para instalar y usar Salas Argentina.");
  });

  if (!navigator.onLine && !isStandalone()) {
    setStatus("Necesitás conexión a internet para instalar y usar Salas Argentina.");
  }

  if ("serviceWorker" in navigator && window.isSecureContext) {
    const workerUrl = new URL("./service-worker.js", document.baseURI);
    const workerScope = new URL("./", document.baseURI).pathname;
    navigator.serviceWorker.register(workerUrl, {scope: workerScope})
      .catch((error) => {
        console.error("No se pudo registrar el Service Worker:", error);
        if (!isStandalone()) setStatus("No se pudo preparar la instalación automática. Revisá tu conexión y recargá la página.");
      });
  } else if (!window.isSecureContext && !isStandalone()) {
    setStatus("La instalación requiere abrir Salas Argentina mediante HTTPS.");
  }
})();
