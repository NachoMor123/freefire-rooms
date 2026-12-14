import type { User } from "firebase/auth";

const apiBase = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

export interface PlayerProfile {
  nickname: string;
  gameId: string;
  createdAt: string;
}

async function request<T>(user: User, path: string, init: RequestInit = {}): Promise<T> {
  const token = await user.getIdToken();
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...init.headers
    }
  });

  if (!response.ok) {
    let message = `Error del servidor (${response.status})`;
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
