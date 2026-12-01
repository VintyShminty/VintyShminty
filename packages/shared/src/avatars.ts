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

// Who each illustration reads as. Three with curly hair (p10, p11, p15) could be either, so they are only in the
// full set.
export const AVATAR_PRESETS_WOMEN = [
  "p02",
  "p03",
  "p06",
  "p07",
  "p12",
  "p13",
  "p16",
] as const satisfies readonly AvatarPresetId[];
export const AVATAR_PRESETS_MEN = [
  "p01",
  "p04",
  "p05",
  "p08",
  "p09",
  "p14",
] as const satisfies readonly AvatarPresetId[];

/**
 * The illustration someone gets when they chose nothing: always the same one for the same account. Someone who shops
 * for women only gets a woman, for men only a man (their Shopping preferences), anyone else any of the 16.
 */
export function presetForUser(userId: string, shopsFor: readonly string[] = []): AvatarPresetId {
  const women = shopsFor.includes("women");
  const men = shopsFor.includes("men");
  const pool: readonly AvatarPresetId[] =
    women && !men ? AVATAR_PRESETS_WOMEN : men && !women ? AVATAR_PRESETS_MEN : AVATAR_PRESET_IDS;
  // FNV-1a, a tiny stable hash. The same id always lands on the same picture.
  let hash = 0x811c9dc5;
  for (let i = 0; i < userId.length; i++) {
    hash ^= userId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return pool[(hash >>> 0) % pool.length] as AvatarPresetId;
}

/** The illustration an avatar address shows, or null when it is an uploaded photo. */
export function presetIdFromUrl(url: string | null | undefined): AvatarPresetId | null {
  const match = url?.match(/\/v1\/avatars\/(p\d{2})\.png$/);
  return match?.[1] && isAvatarPresetId(match[1]) ? match[1] : null;
}
