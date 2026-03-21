import { put } from "@vercel/blob";
import { writeFile, mkdir } from "fs/promises";
import path from "path";

export interface StoredImage {
  url: string;
  filename: string;
  size: number;
  mimeType: string;
}

/**
 * Saves an image to cloud blob storage (Vercel Blob) when BLOB_READ_WRITE_TOKEN
 * is set, or falls back to the local filesystem for development.
 *
 * In production (Vercel), the filesystem is read-only so cloud storage is required.
 * Set BLOB_READ_WRITE_TOKEN in your Vercel project environment variables.
 */
export async function saveImageLocally(
  sketchbookId: string,
  file: File
): Promise<StoredImage> {
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const ext = path.extname(file.name) || ".bin";
    const safeName = `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`;
    const pathname = `uploads/${sketchbookId}/${safeName}`;

    const blob = await put(pathname, file, {
      access: "public",
      contentType: file.type,
    });

    return {
      url: blob.url,
      filename: file.name,
      size: file.size,
      mimeType: file.type,
    };
  }

  // Local dev fallback: write to public/uploads/
  const ext = path.extname(file.name) || ".bin";
  const safeName = `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`;
  const dir = path.join(process.cwd(), "public", "uploads", sketchbookId);

  await mkdir(dir, { recursive: true });

  const bytes = await file.arrayBuffer();
  await writeFile(path.join(dir, safeName), Buffer.from(bytes));

  return {
    url: `/uploads/${sketchbookId}/${safeName}`,
    filename: file.name,
    size: file.size,
    mimeType: file.type,
  };
}
