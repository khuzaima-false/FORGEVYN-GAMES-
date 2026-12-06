/**
 * One-time migration: compress every existing game thumbnail in Supabase
 * Storage and update the matching games row so the 5 GB quota records the
 * compressed byte size.
 *
 * Usage (never commit the secret):
 *   $env:SUPABASE_SECRET_KEY = "<Supabase secret key>"
 *   node scripts/compress-existing-thumbnails.mjs
 *
 * Optional:
 *   $env:SUPABASE_URL = "https://your-project.supabase.co"
 */

import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";

const BUCKET = "game-thumbnails";
const MAX_WIDTH = 1280;
const MAX_HEIGHT = 720;
const WEBP_QUALITY = 82;
const SKIP_WEBP_BYTES = 400 * 1024;

async function resolveSupabaseUrl() {
  if (process.env.SUPABASE_URL) return process.env.SUPABASE_URL;

  for (const file of [".env.local", ".env.production"]) {
    try {
      const text = await readFile(file, "utf8");
      const line = text
        .split(/\r?\n/)
        .find((entry) => entry.startsWith("NEXT_PUBLIC_SUPABASE_URL="));

      if (line) {
        return line.slice("NEXT_PUBLIC_SUPABASE_URL=".length).trim().replace(/^["']|["']$/g, "");
      }
    } catch {
      // Try the next env file.
    }
  }

  throw new Error("Set SUPABASE_URL or add NEXT_PUBLIC_SUPABASE_URL to .env.local.");
}

function webpPath(path) {
  const slash = path.lastIndexOf("/");
  const dot = path.lastIndexOf(".");

  if (dot > slash) return `${path.slice(0, dot)}.webp`;
  return `${path}.webp`;
}

async function listAllObjects(supabase, prefix = "", files = []) {
  const limit = 1000;
  let offset = 0;

  while (true) {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .list(prefix, {
        limit,
        offset,
        sortBy: { column: "name", order: "asc" },
      });

    if (error) throw error;
    if (!data?.length) break;

    for (const item of data) {
      if (item.name === ".emptyFolderPlaceholder") continue;

      const path = prefix ? `${prefix}${item.name}` : item.name;

      if (item.id) {
        files.push(path);
      } else {
        await listAllObjects(supabase, `${path}/`, files);
      }
    }

    if (data.length < limit) break;
    offset += limit;
  }

  return files;
}

async function main() {
  const url = await resolveSupabaseUrl();
  const secretKey = process.env.SUPABASE_SECRET_KEY;

  if (!secretKey) {
    throw new Error("SUPABASE_SECRET_KEY is required.");
  }

  const supabase = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  console.log("Listing thumbnails…");
  const objects = await listAllObjects(supabase);
  console.log(`Found ${objects.length} thumbnail object(s).`);

  let compressed = 0;
  let skipped = 0;
  let failed = 0;
  let savedBytes = 0;

  for (const path of objects) {
    try {
      const { data: blob, error: downloadError } = await supabase.storage
        .from(BUCKET)
        .download(path);

      if (downloadError) throw downloadError;
      if (!blob) throw new Error("Empty download.");

      const input = Buffer.from(await blob.arrayBuffer());
      const meta = await sharp(input).metadata();

      const alreadySmallWebp =
        path.toLowerCase().endsWith(".webp") &&
        input.length <= SKIP_WEBP_BYTES &&
        (meta.width ?? 0) <= MAX_WIDTH &&
        (meta.height ?? 0) <= MAX_HEIGHT;

      if (alreadySmallWebp) {
        skipped += 1;
        continue;
      }

      const output = await sharp(input)
        .rotate()
        .resize({
          width: MAX_WIDTH,
          height: MAX_HEIGHT,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: WEBP_QUALITY })
        .toBuffer();

      if (output.length >= input.length) {
        skipped += 1;
        continue;
      }

      const nextPath = webpPath(path);
      const { error: uploadError } = await supabase.storage
        .from(BUCKET)
        .upload(nextPath, output, {
          contentType: "image/webp",
          cacheControl: "3600",
          upsert: true,
        });

      if (uploadError) throw uploadError;

      const publicUrl = supabase.storage.from(BUCKET).getPublicUrl(nextPath).data
        .publicUrl;

      const { data: updatedGames, error: dbError } = await supabase
        .from("games")
        .update({
          thumbnail_url: publicUrl,
          thumbnail_path: nextPath,
          asset_bytes: output.length,
        })
        .eq("thumbnail_path", path)
        .select("id");

      if (dbError) throw dbError;

      if (!updatedGames?.length) {
        // Do not leave an unreferenced copy behind.
        if (nextPath !== path) {
          await supabase.storage.from(BUCKET).remove([nextPath]);
        }
        skipped += 1;
        continue;
      }

      if (nextPath !== path) {
        const { error: removeError } = await supabase.storage
          .from(BUCKET)
          .remove([path]);

        if (removeError) throw removeError;
      }

      compressed += 1;
      savedBytes += input.length - output.length;
      console.log(
        `${path} → ${nextPath} (${input.length} → ${output.length} bytes)`,
      );
    } catch (error) {
      failed += 1;
      console.error(`Failed ${path}:`, error instanceof Error ? error.message : error);
    }
  }

  console.log("");
  console.log(`Compressed: ${compressed}`);
  console.log(`Skipped: ${skipped}`);
  console.log(`Failed: ${failed}`);
  console.log(`Saved: ${savedBytes} bytes`);

  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
