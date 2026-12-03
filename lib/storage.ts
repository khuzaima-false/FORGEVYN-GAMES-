/**
 * Storage accounting for ForgeVyn.
 *
 * Every developer gets 5 GB of free storage. The authoritative numbers live in
 * developer_profiles.storage_used_bytes / storage_limit_bytes and are kept in
 * sync by the games_storage_quota trigger in Supabase. These helpers mirror the
 * same byte rules in the browser so the Studio can block a save before it hits
 * the database and show the remaining space.
 */

export const FREE_STORAGE_LIMIT_BYTES = 5_368_709_120; // 5 GiB

const encoder = new TextEncoder();

export function utf8ByteLength(value: string | null | undefined): number {
  if (!value) return 0;
  return encoder.encode(value).byteLength;
}

export type GameStorageInput = {
  /** The generated HTML/JS bundle stored in games.game_code. */
  gameCode?: string | null;
  /** Data-URI thumbnails are stored inline and count toward the quota. */
  thumbnailUrl?: string | null;
  /** Size of uploaded assets (e.g. a thumbnail file) that will be stored. */
  assetBytes?: number;
};

/** Mirrors public.games.storage_bytes in the database. */
export function gameStorageBytes({
  gameCode,
  thumbnailUrl,
  assetBytes = 0,
}: GameStorageInput): number {
  const codeBytes = utf8ByteLength(gameCode);
  const inlineThumbnailBytes =
    thumbnailUrl && thumbnailUrl.startsWith("data:")
      ? utf8ByteLength(thumbnailUrl)
      : 0;

  return codeBytes + inlineThumbnailBytes + Math.max(0, Math.trunc(assetBytes));
}

export function formatStorage(bytes: number): string {
  const value = Math.max(0, Math.trunc(bytes));

  if (value >= 1024 ** 4) {
    return `${(value / 1024 ** 4).toFixed(2)} TB`;
  }

  if (value >= 1024 ** 3) {
    const gigabytes = value / 1024 ** 3;
    return `${Number.isInteger(gigabytes) ? gigabytes : gigabytes.toFixed(2)} GB`;
  }

  if (value >= 1024 ** 2) {
    return `${(value / 1024 ** 2).toFixed(1)} MB`;
  }

  if (value >= 1024) {
    return `${(value / 1024).toFixed(1)} KB`;
  }

  return `${value} B`;
}

export type StorageStatus = {
  usedBytes: number;
  limitBytes: number;
  remainingBytes: number;
  incomingBytes: number;
  allowed: boolean;
  remainingAfterBytes: number;
  percentUsed: number;
};

export function getStorageStatus(
  usedBytes: number,
  limitBytes: number,
  incomingBytes = 0,
): StorageStatus {
  const used = Math.max(0, Math.trunc(usedBytes));
  const limit = limitBytes > 0 ? Math.trunc(limitBytes) : FREE_STORAGE_LIMIT_BYTES;
  const incoming = Math.max(0, Math.trunc(incomingBytes));
  const remaining = Math.max(limit - used, 0);
  const allowed = used + incoming <= limit;
  const remainingAfter = Math.max(limit - used - incoming, 0);

  return {
    usedBytes: used,
    limitBytes: limit,
    remainingBytes: remaining,
    incomingBytes: incoming,
    allowed,
    remainingAfterBytes: remainingAfter,
    percentUsed: limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0,
  };
}
