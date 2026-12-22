(() => {
  "use strict";

  const root = document.documentElement;
  const gate = document.getElementById("pwa-install-gate");
  const button = document.getElementById("pwa-install-button");
  const status = document.getElementById("pwa-status");
  const instructions = document.getElementById("pwa-instructions");
  const instructionsTitle = document.getElementById("pwa-instructions-title");
  const instructionsCopy = document.getElementById("pwa-instructions-copy");
  const externalGuide = document.getElementById("pwa-external-guide");
  const externalCopy = document.getElementById("pwa-external-copy");
  const externalOpenButton = document.getElementById("pwa-open-external");
  const copyLinkButton = document.getElementById("pwa-copy-link");
  const gateFeatures = gate?.querySelector(".pwa-gate-features");

  if (!gate || !button) return;

  let deferredInstallPrompt = null;
  let installRequested = false;

  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(navigator.userAgent);
  const isInstagramBrowser = /Instagram/i.test(navigator.userAgent);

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
    appModulePromise = import("./app.js?v=salas-app-20261222-communitylinksfix1").catch((error) => {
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

  async function copyText(value) {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(value);
        return;
      } catch (error) {
        // Use the selection fallback in embedded browsers with restricted clipboard access.
      }
    }
    const field = document.createElement("textarea");
    field.value = value;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    field.style.top = "-1000px";
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand("copy");
    field.remove();
    if (!copied) throw new Error("No se pudo copiar el enlace.");
  }

  function showInstagramExternalGuide() {
    const title = document.getElementById("pwa-gate-title");
    const kicker = document.querySelector(".pwa-gate-kicker");
    const intro = document.querySelector(".pwa-gate-intro");
    if (title) title.textContent = "ABRÍ EN TU NAVEGADOR";
    if (kicker) kicker.textContent = "SALAS ARGENTINA · ACCESO DESDE INSTAGRAM";
    if (intro) intro.textContent = "Instagram abrió este enlace dentro de su propio navegador. Para instalar Salas Argentina y usar todas sus funciones, abrila en Chrome o Safari.";
    if (gateFeatures) gateFeatures.hidden = true;
    button.hidden = true;
    if (externalGuide) externalGuide.hidden = false;

    if (isAndroid) {
      if (externalCopy) externalCopy.textContent = "En Android podés intentar abrir este mismo enlace directamente en Chrome. Si no se abre, tocá los tres puntos (⋯) de Instagram y elegí “Abrir en navegador externo”.";
      if (externalOpenButton) externalOpenButton.hidden = false;
    } else if (isIOS) {
      if (externalCopy) externalCopy.textContent = "En iPhone o iPad, tocá los tres puntos (⋯) de Instagram y elegí “Abrir en navegador externo”. Cuando se abra Safari, usá Compartir → “Agregar a pantalla de inicio” para instalar la aplicación.";
    } else {
      if (externalCopy) externalCopy.textContent = "Tocá los tres puntos (⋯) del navegador de Instagram y elegí “Abrir en navegador externo”. Después abrí Salas Argentina en un navegador compatible.";
    }
    setStatus("Primero abrí el enlace fuera de Instagram. No necesitás registrarte ni pagar desde esta pantalla.");
  }

  if (externalOpenButton) {
    externalOpenButton.addEventListener("click", () => {
      const target = new URL("./", document.baseURI);
      const intentPath = target.host + target.pathname + target.search + target.hash;
      const intentUrl = "intent://" + intentPath +
        "#Intent;scheme=" + target.protocol.slice(0, -1) +
        ";package=com.android.chrome;S.browser_fallback_url=" +
        encodeURIComponent(target.href) + ";end";
      window.location.assign(intentUrl);
    });
  }

  if (copyLinkButton) {
    copyLinkButton.addEventListener("click", async () => {
      try {
        await copyText(new URL("./", document.baseURI).href);
        setStatus("Enlace copiado. Pegalo en Chrome o en el navegador externo.");
      } catch (error) {
        console.error("No se pudo copiar el enlace:", error);
        setStatus("No se pudo copiar automáticamente. Mantené presionada la dirección y copiala.");
      }
    });
  }

  if (isStandalone()) {
    enterApp();
  } else {
    root.classList.add("pwa-install-required");
    gate.hidden = false;

    if (isInstagramBrowser) {
      showInstagramExternalGuide();
    } else {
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
  }

  window.addEventListener("online", () => {
    if (!isStandalone() && !isInstagramBrowser) setStatus("Conexión restablecida. Ya podés completar la instalación.");
  });
  window.addEventListener("offline", () => {
    if (!isStandalone() && !isInstagramBrowser) setStatus("Necesitás conexión a internet para instalar y usar Salas Argentina.");
  });

  if (!navigator.onLine && !isStandalone() && !isInstagramBrowser) {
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
