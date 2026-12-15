// Adaptador de demostración: persistencia local aislada del backend real.
const KEYS = { profile: "sa.demo.profile.v1", rooms: "sa.demo.rooms.v1", registrations: "sa.demo.registrations.v1", results: "sa.demo.results.v1" };
function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function write(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
function makeId(prefix) { return prefix + "_" + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2)); }
function dateKey(value) { const d = new Date(value); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-"); }
function rooms() { return read(KEYS.rooms, []); }
function registrations() { return read(KEYS.registrations, []); }
function results() { return read(KEYS.results, []); }
function copy(value) { return JSON.parse(JSON.stringify(value)); }

export const demoRepository = {
  mode: "demo",
  async getProfile() { return read(KEYS.profile, null); },
  async saveProfile(profile) {
    const saved = { nickname: profile.nickname, playerId: profile.playerId, updatedAt: new Date().toISOString() };
    write(KEYS.profile, saved); return copy(saved);
  },
  async getActiveRoom() { return copy(rooms().find(item => item.status === "active") || null); },
  async listRooms() { return copy(rooms().sort((a,b) => b.createdAt.localeCompare(a.createdAt))); },
  async createRoom(input) {
    const data = rooms();
    if (data.some(item => item.status === "active")) throw new Error("Ya existe una sala activa. Cerrala antes de crear otra.");
    const room = { id: makeId("room"), startAt: input.startAt, gameRoomId: input.gameRoomId, gameRoomPassword: input.gameRoomPassword, status: "active", createdAt: new Date().toISOString(), closedAt: null };
    data.push(room); write(KEYS.rooms, data); return copy(room);
  },
  async updateRoom(id, input) {
    const data = rooms(), room = data.find(item => item.id === id && item.status === "active");
    if (!room) throw new Error("No se encontró una sala activa para editar.");
    Object.assign(room, input); write(KEYS.rooms, data); return copy(room);
  },
  async closeRoom(id) {
    const data = rooms(), room = data.find(item => item.id === id && item.status === "active");
    if (!room) throw new Error("La sala ya no está activa.");
    room.status = "closed"; room.closedAt = new Date().toISOString(); write(KEYS.rooms, data); return copy(room);
  },
  async registerForRoom(roomId) {
    const profile = read(KEYS.profile, null);
    if (!profile) throw new Error("Primero completá tu perfil.");
    if (!rooms().some(item => item.id === roomId && item.status === "active")) throw new Error("La sala ya no está disponible.");
    const data = registrations(), existing = data.find(item => item.roomId === roomId && item.playerId === profile.playerId);
    if (existing) return { ...copy(existing), alreadyRegistered: true };
    if (data.filter(item => item.roomId === roomId).length >= 48) throw new Error("La sala ya completó sus 48 lugares.");
    const item = { id: makeId("registration"), roomId, nickname: profile.nickname, playerId: profile.playerId, registeredAt: new Date().toISOString(), status: "demo" };
    data.push(item); write(KEYS.registrations, data); return copy(item);
  },
  async getRoomRoster(roomId) { return copy(registrations().filter(item => item.roomId === roomId).sort((a,b) => a.registeredAt.localeCompare(b.registeredAt))); },
  async saveKills(roomId, playerId, kills) {
    const room = rooms().find(item => item.id === roomId);
    if (!room) throw new Error("No se encontró la sala.");
    const player = registrations().find(item => item.roomId === roomId && item.playerId === playerId);
    if (!player) throw new Error("Solo se pueden cargar resultados de jugadores inscriptos.");
    const data = results(), date = dateKey(room.startAt), existing = data.find(item => item.roomId === roomId && item.playerId === playerId && item.date === date);
    if (existing) { existing.kills = kills; existing.updatedAt = new Date().toISOString(); }
    else data.push({ roomId, playerId, nickname: player.nickname, date, kills, updatedAt: new Date().toISOString() });
    write(KEYS.results, data); return { roomId, playerId, nickname: player.nickname, date, kills };
  },
  async getDailyRanking(date) {
    const allRooms = rooms(), allPlayers = registrations(), scored = results().filter(item => item.date === date);
    const ids = new Set(allRooms.filter(room => dateKey(room.startAt) === date).map(room => room.id));
    const map = new Map();
    allPlayers.filter(item => ids.has(item.roomId)).forEach(item => map.set(item.roomId+"::"+item.playerId, { roomId:item.roomId, playerId:item.playerId, nickname:item.nickname, kills:0 }));
    scored.forEach(item => map.set(item.roomId+"::"+item.playerId, { roomId:item.roomId, playerId:item.playerId, nickname:item.nickname, kills:item.kills }));
    return Array.from(map.values()).sort((a,b) => b.kills-a.kills || a.nickname.localeCompare(b.nickname));
  }
};