import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { saveImageLocally } from "@/lib/storage";

const MAX_IMAGES = 10;
const MAX_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

// POST /api/sketchbooks/[id]/images — upload an image file to a sketchbook
// Accepts multipart/form-data with a single "image" field (File).
// Validates: JPEG/PNG/WebP only, max 10 MB, max 10 images per sketchbook.
// Stores the file locally (dev) and records metadata in the database.
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: sketchbookId } = await params;

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  });

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const sketchbook = await prisma.sketchbook.findFirst({
    where: { id: sketchbookId, userId: user.id },
    include: { images: { select: { id: true } } },
  });

  if (!sketchbook) {
    return NextResponse.json({ error: "Sketchbook not found" }, { status: 404 });
  }

  if (sketchbook.images.length >= MAX_IMAGES) {
    return NextResponse.json(
      { error: `Maximum ${MAX_IMAGES} images per sketchbook (Etsy limit)` },
      { status: 422 }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid multipart form data" }, { status: 400 });
  }

  const file = formData.get("image");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "image field is required" }, { status: 400 });
  }

  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return NextResponse.json(
      { error: "Unsupported image format. Accepted formats: JPEG, PNG, WebP" },
      { status: 422 }
    );
  }

  if (file.size > MAX_SIZE_BYTES) {
    return NextResponse.json(
      { error: "Image exceeds maximum allowed size of 10 MB" },
      { status: 422 }
    );
  }

  const stored = await saveImageLocally(sketchbookId, file);

  const image = await prisma.sketchbookImage.create({
    data: {
      sketchbookId,
      url: stored.url,
      filename: stored.filename,
      size: stored.size,
      mimeType: stored.mimeType,
    },
  });

  return NextResponse.json(image, { status: 201 });
}
