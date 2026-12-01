import { avatarPresetPath, isPresetAvatarKey, presetForUser, presetIdFromKey } from "@vinty/shared";
import type { Storage } from "./storage.js";

// The server's own public address, for the illustrated avatars it serves (routes/avatars.ts). Set once in buildApp
// from BETTER_AUTH_URL, which is that address.
let serverUrl = "http://localhost:3000";

export function setAvatarServerUrl(url: string) {
  serverUrl = url.replace(/\/$/, "");
}

/**
 * The picture to show for a person (D-070): their uploaded photo, else the illustration they chose, else the one
 * picked for their account (a woman or a man when their Shopping preferences say so). Never null, so nobody shows an
 * empty circle.
 */
export function avatarUrlFor(
  storage: Pick<Storage, "publicUrl">,
  userId: string,
  avatarKey: string | null,
  shopsFor: readonly string[] | null = null,
): string {
  if (avatarKey && !isPresetAvatarKey(avatarKey)) return storage.publicUrl(avatarKey);
  return `${serverUrl}${avatarPresetPath(presetIdFromKey(avatarKey) ?? presetForUser(userId, shopsFor ?? []))}`;
}
