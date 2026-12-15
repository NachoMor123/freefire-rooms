// Adaptador de producción futuro: D1 solo se consulta a través del Worker.
import { APP_CONFIG } from "./config.js";
async function request(path, options = {}) {
  if (!APP_CONFIG.apiBaseUrl) throw new Error("Falta configurar la URL de la API.");
  const provider = globalThis.SA_AUTH_TOKEN_PROVIDER;
  const token = typeof provider === "function" ? await provider() : null;
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetch(APP_CONFIG.apiBaseUrl.replace(/\/$/, "") + path, { ...options, headers, cache: "no-store" });
  const payload = response.status === 204 ? null : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || "La API respondió con estado " + response.status + ".");
  return payload?.data ?? payload;
}
const json = (method, body) => ({ method, body: JSON.stringify(body) });
export const apiRepository = {
  mode: "api",
  getProfile: () => request("/v1/me"),
  saveProfile: profile => request("/v1/me", json("PUT", profile)),
  getActiveRoom: () => request("/v1/rooms/active"),
  listRooms: () => request("/v1/admin/rooms"),
  createRoom: input => request("/v1/admin/rooms", json("POST", input)),
  updateRoom: (id, input) => request("/v1/admin/rooms/" + encodeURIComponent(id), json("PATCH", input)),
  closeRoom: id => request("/v1/admin/rooms/" + encodeURIComponent(id) + "/close", json("POST", {})),
  registerForRoom: id => request("/v1/rooms/" + encodeURIComponent(id) + "/registrations", json("POST", {})),
  getRoomRoster: id => request("/v1/rooms/" + encodeURIComponent(id) + "/roster"),
  saveKills: (roomId, playerId, kills) => request("/v1/admin/rooms/" + encodeURIComponent(roomId) + "/results/" + encodeURIComponent(playerId), json("PUT", { kills })),
  getDailyRanking: date => request("/v1/rankings/daily?date=" + encodeURIComponent(date))
};