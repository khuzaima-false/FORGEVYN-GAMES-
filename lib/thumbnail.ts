/**
 * Browser thumbnail compression.
 *
 * Keeps thumbnails under 1280x720, converts them to WebP when supported, and
 * returns the final byte size so the Supabase quota records the saved size.
 */

export type CompressedThumbnail = {
  blob: Blob;
  extension: string;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
};

const MAX_WIDTH = 1280;
const MAX_HEIGHT = 720;
const WEBP_QUALITY = 0.82;
const JPEG_QUALITY = 0.85;

function extensionForType(type: string): string {
  if (type === "image/webp") return "webp";
  if (type === "image/jpeg") return "jpg";
  if (type === "image/png") return "png";
  return "img";
}

async function loadBitmap(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup?: () => void;
}> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: "from-image",
      });

      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall through to the Image element path.
    }
  }

  const url = URL.createObjectURL(file);

  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error("Could not read that image."));
    element.src = url;
  });

  return {
    source: image,
    width: image.naturalWidth,
    height: image.naturalHeight,
    cleanup: () => URL.revokeObjectURL(url),
  };
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

export async function compressThumbnail(file: File): Promise<CompressedThumbnail> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Choose a PNG, JPG or WebP image.");
  }

  const loaded = await loadBitmap(file);

  try {
    const scale = Math.min(
      1,
      MAX_WIDTH / Math.max(loaded.width, 1),
      MAX_HEIGHT / Math.max(loaded.height, 1),
    );

    const width = Math.max(1, Math.round(loaded.width * scale));
    const height = Math.max(1, Math.round(loaded.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Image compression is not supported here.");

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#060913";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(loaded.source, 0, 0, width, height);

    let blob = await canvasToBlob(canvas, "image/webp", WEBP_QUALITY);

    if (!blob || blob.type !== "image/webp") {
      blob = await canvasToBlob(canvas, "image/jpeg", JPEG_QUALITY);
    }

    if (!blob) throw new Error("Could not compress that image.");

    // Never make storage worse: keep the smaller of original and compressed.
    const blobIsImage = blob.type.startsWith("image/");
    const chosen = blobIsImage && blob.size < file.size ? blob : file;

    return {
      blob: chosen,
      extension: extensionForType(chosen.type),
      originalBytes: file.size,
      compressedBytes: chosen.size,
      width,
      height,
    };
  } finally {
    loaded.cleanup?.();
  }
}
