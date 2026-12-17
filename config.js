// Configuración pública del cliente. Esta rama apunta al backend aislado de staging.
export const APP_CONFIG = Object.freeze({
  mode: "api",
  apiBaseUrl: "https://freefire-rooms-api-staging.barbervip.workers.dev",
  maxPlayersPerRoom: 48,
  whatsappNumber: "5492617529885"
});
