// Illustrated avatars (D-070). A person without a photo shows one of these: the one they chose, or else one picked
// from their account id, so it never changes. The pictures are served by the server at /v1/avatars/<id>.png.
// A chosen one is saved in the profile's avatar key as "preset/<id>", so no table changes were needed.

export const AVATAR_PRESET_IDS = [
  "p01",
  "p02",
  "p03",
  "p04",
  "p05",
  "p06",
  "p07",
  "p08",
  "p09",
  "p10",
  "p11",
  "p12",
  "p13",
  "p14",
  "p15",
  "p16",
] as const;

export type AvatarPresetId = (typeof AVATAR_PRESET_IDS)[number];

const PRESET_PREFIX = "preset/";

export function isAvatarPresetId(value: string): value is AvatarPresetId {
  return (AVATAR_PRESET_IDS as readonly string[]).includes(value);
}

/** The avatar key that saves a chosen illustration. */
export function presetAvatarKey(id: AvatarPresetId): string {
  return `${PRESET_PREFIX}${id}`;
}

/** The illustration an avatar key points to, or null for an uploaded photo (or an unknown preset). */
export function presetIdFromKey(key: string | null | undefined): AvatarPresetId | null {
  if (!key?.startsWith(PRESET_PREFIX)) return null;
  const id = key.slice(PRESET_PREFIX.length);
  return isAvatarPresetId(id) ? id : null;
}

/** True for any key in the shared illustrations space, valid or not. Such keys are never files in storage. */
export function isPresetAvatarKey(key: string | null | undefined): boolean {
  return Boolean(key?.startsWith(PRESET_PREFIX));
}

/** Where the server serves an illustration, from its own address. */
export function avatarPresetPath(id: AvatarPresetId): string {
  return `/v1/avatars/${id}.png`;
}

/** The illustration someone gets when they chose nothing: always the same one for the same account. */
export function presetForUser(userId: string): AvatarPresetId {
  // FNV-1a, a tiny stable hash. The same id always lands on the same picture.
  let hash = 0x811c9dc5;
  for (let i = 0; i < userId.length; i++) {
    hash ^= userId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return AVATAR_PRESET_IDS[(hash >>> 0) % AVATAR_PRESET_IDS.length] as AvatarPresetId;
}

/** The illustration an avatar address shows, or null when it is an uploaded photo. */
export function presetIdFromUrl(url: string | null | undefined): AvatarPresetId | null {
  const match = url?.match(/\/v1\/avatars\/(p\d{2})\.png$/);
  return match?.[1] && isAvatarPresetId(match[1]) ? match[1] : null;
}
