(() => {
  "use strict";

  const button = document.getElementById("pwa-install-button");
  const title = document.getElementById("pwa-title");
  const description = document.getElementById("pwa-description");
  const status = document.getElementById("pwa-status");
  const instructions = document.getElementById("pwa-instructions");
  const instructionsTitle = document.getElementById("pwa-instructions-title");
  const instructionsCopy = document.getElementById("pwa-instructions-copy");
  const instructionsClose = document.getElementById("pwa-instructions-close");

  if (!button) return;

  let deferredInstallPrompt = null;
  let installCompleted = false;

  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(navigator.userAgent);
  const isStandalone = () =>
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    navigator.standalone === true;

  function setStatus(message) {
    if (status) status.textContent = message || "";
  }

  function setInstalledState(message) {
    installCompleted = true;
    if (title) title.textContent = "SALAS ARGENTINA ESTÁ INSTALADA";
    if (description) description.textContent = "Abriste la aplicación desde su icono. Ya podés usarla como una app.";
    if (button) button.hidden = true;
    if (instructions) instructions.hidden = true;
    setStatus(message || "APLICACIÓN ABIERTA EN MODO INSTALADO.");
  }

  function getInstallInstructions() {
    if (isIOS) {
      return {
        title: "INSTALAR EN IPHONE O IPAD",
        text: "Abrí esta página en Safari. Tocá el botón Compartir, elegí “Agregar a pantalla de inicio” (puede estar dentro de “Más”), activá “Abrir como app” si aparece y tocá “Agregar”."
      };
    }
    if (isAndroid) {
      return {
        title: "INSTALAR EN ANDROID",
        text: "Abrí esta página en Chrome. Tocá el menú ⋮ y elegí “Instalar aplicación” o “Agregar a pantalla principal”. Confirmá la instalación. Si no aparece, actualizá Chrome y volvé a revisar el menú."
      };
    }
    if (/windows|macintosh|mac os x|linux/i.test(navigator.userAgent)) {
      return {
        title: "INSTALAR EN ESTA COMPUTADORA",
        text: "En Chrome o Edge, tocá el ícono de instalar de la barra de direcciones. También podés abrir el menú ⋮ y elegir “Instalar Salas Argentina”."
      };
    }
    return {
      title: "CÓMO INSTALAR",
      text: "Abrí Salas Argentina en un navegador compatible y buscá la opción “Instalar aplicación” o “Agregar a pantalla de inicio” en el menú del navegador."
    };
  }

  function showInstructions() {
    const steps = getInstallInstructions();
    if (instructionsTitle) instructionsTitle.textContent = steps.title;
    if (instructionsCopy) instructionsCopy.textContent = steps.text;
    if (instructions) instructions.hidden = false;
    button.textContent = "OCULTAR INSTRUCCIONES";
    setStatus("SEGUÍ LOS PASOS DE TU DISPOSITIVO PARA AGREGAR LA APP.");
  }

  function hideInstructions() {
    if (instructions) instructions.hidden = true;
    button.textContent = deferredInstallPrompt ? "INSTALAR APP" : "VER CÓMO INSTALAR";
  }

  if (isStandalone()) {
    setInstalledState();
  } else if (isIOS) {
    button.textContent = "CÓMO INSTALAR EN IPHONE";
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (!installCompleted) {
      button.textContent = "INSTALAR APP";
      setStatus("INSTALACIÓN DISPONIBLE EN ESTE NAVEGADOR.");
    }
  });

  window.addEventListener("appinstalled", () => {
    setInstalledState("INSTALACIÓN COMPLETADA EN ESTE DISPOSITIVO.");
  });

  button.addEventListener("click", async () => {
    if (installCompleted || isStandalone()) {
      setInstalledState();
      return;
    }

    if (instructions && !instructions.hidden) {
      hideInstructions();
      return;
    }

    if (!deferredInstallPrompt) {
      showInstructions();
      return;
    }

    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    button.disabled = true;
    button.textContent = "ABRIENDO INSTALACIÓN...";
    setStatus("CONFIRMÁ LA INSTALACIÓN EN LA VENTANA DEL NAVEGADOR.");

    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice && choice.outcome === "accepted") {
        setStatus("INSTALACIÓN ACEPTADA. EL NAVEGADOR TERMINARÁ EL PROCESO.");
      } else {
        setStatus("NO SE INSTALÓ. PODÉS VOLVER A INTENTARLO DESDE EL MENÚ DEL NAVEGADOR.");
      }
    } catch (error) {
      console.error("No se pudo abrir el diálogo de instalación:", error);
      setStatus("EL NAVEGADOR NO PUDO ABRIR LA INSTALACIÓN. MOSTRAMOS LOS PASOS MANUALES.");
      showInstructions();
    } finally {
      button.disabled = false;
      if (!installCompleted && (!instructions || instructions.hidden)) {
        button.textContent = "VER CÓMO INSTALAR";
      }
    }
  });

  if (instructionsClose) {
    instructionsClose.addEventListener("click", hideInstructions);
  }

  window.addEventListener("online", () => {
    if (!installCompleted) setStatus("CONEXIÓN RESTABLECIDA. LOS DATOS Y PAGOS VUELVEN A REQUERIR CONEXIÓN.");
  });
  window.addEventListener("offline", () => {
    setStatus("SIN CONEXIÓN: LA INTERFAZ PUEDE ABRIRSE, PERO SALAS, SINCRONIZACIÓN Y PAGOS NECESITAN INTERNET.");
  });

  if (!navigator.onLine) {
    setStatus("SIN CONEXIÓN: SALAS, SINCRONIZACIÓN Y PAGOS NECESITAN INTERNET.");
  }

  if ("serviceWorker" in navigator && window.isSecureContext) {
    const workerUrl = new URL("./service-worker.js", document.baseURI);
    const workerScope = new URL("./", document.baseURI).pathname;
    navigator.serviceWorker.register(workerUrl, {scope: workerScope})
      .catch((error) => {
        console.error("No se pudo registrar el Service Worker:", error);
        if (!installCompleted) setStatus("NO SE ACTIVÓ EL MODO SIN CONEXIÓN. LA WEB SIGUE DISPONIBLE CON INTERNET.");
      });
  } else if (!window.isSecureContext) {
    setStatus("EL MODO INSTALABLE REQUIERE ABRIR LA WEB MEDIANTE HTTPS.");
  }
})();
