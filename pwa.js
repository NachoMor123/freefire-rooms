(() => {
  "use strict";
  const root = document.documentElement;

  async function startApplication() {
    try {
      await import("./app.js?v=sa-app-ux-instagram-scroll-brand-20261230-v1");
    } catch (error) {
      console.error("No se pudo iniciar Salas Argentina:", error);
      const message = document.getElementById("public-error");
      if (message) message.textContent = "No pudimos abrir la aplicación. Revisá tu conexión y recargá.";
    }
  }

  if ("serviceWorker" in navigator && window.isSecureContext) {
    const workerUrl = new URL("./service-worker.js", document.baseURI);
    const workerScope = new URL("./", document.baseURI).pathname;
    navigator.serviceWorker.register(workerUrl, { scope: workerScope })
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
})();
