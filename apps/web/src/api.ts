import type { User } from "firebase/auth";

const apiBase = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

export interface PlayerProfile {
  nickname: string;
  gameId: string;
  createdAt: string;
}

export interface AdminOverview {
  players: number;
  rooms: number;
  openRooms: number;
  registrations: number;
  paidRegistrations: number;
}

export interface AdminRoom {
  id: string;
  name: string;
  status: string;
  startsAt: string;
  capacity: number;
  entryFeeArs: number;
  rewardPerKillArs: number;
  paidSeats: number;
  pendingSeats: number;
  availableSeats: number;
}

export interface AdminPlayer {
  email: string;
  nickname: string;
  gameId: string;
  createdAt: string;
}

async function request<T>(user: User, path: string, init: RequestInit = {}): Promise<T> {
  const token = await user.getIdToken();
  const response = await fetch(apiBase + path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
      ...init.headers
    }
  });

  if (!response.ok) {
    let message = "Error del servidor (" + response.status + ")";
    try {
      const body = await response.json() as { message?: string };
      message = body.message ?? message;
    } catch {
      // Preserve generic error for non-JSON responses.
    }
    throw new Error(message);
  }

  return response.json() as Promise<T>;
}

export async function getMyProfile(user: User): Promise<PlayerProfile | null> {
  const result = await request<{ player: PlayerProfile | null }>(user, "/api/player/me");
  return result.player;
}

export function createMyProfile(user: User, input: { nickname: string; gameId: string }) {
  return request<{ created: boolean; player: PlayerProfile }>(user, "/api/player/profile", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function getAdminAccess(user: User) {
  return request<{ admin: boolean }>(user, "/api/admin/me");
}

export function getAdminOverview(user: User) {
  return request<AdminOverview>(user, "/api/admin/overview");
}

export async function getAdminRooms(user: User) {
  const result = await request<{ rooms: AdminRoom[] }>(user, "/api/admin/rooms");
  return result.rooms;
}

export async function getAdminPlayers(user: User) {
  const result = await request<{ players: AdminPlayer[] }>(user, "/api/admin/players");
  return result.players;
}

export function createAdminRoom(
  user: User,
  input: { name: string; startsAt: string; entryFeeArs: number; rewardPerKillArs: number }
) {
  return request<{ created: boolean; room: AdminRoom }>(user, "/api/admin/rooms", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function updateAdminRoomStatus(user: User, roomId: string, status: "open" | "closed") {
  return request<{ updated: boolean; roomId: string; status: string }>(
    user,
    "/api/admin/rooms/" + encodeURIComponent(roomId) + "/status",
    { method: "POST", body: JSON.stringify({ status }) }
  );
}
