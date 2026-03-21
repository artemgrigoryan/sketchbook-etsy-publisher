import { writeFile, mkdir } from "fs/promises";
import path from "path";

export interface StoredImage {
  url: string;
  filename: string;
  size: number;
  mimeType: string;
}

export async function saveImageLocally(
  sketchbookId: string,
  file: File
): Promise<StoredImage> {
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
