import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// Etsy title limit: 140 chars, description: 16000 chars
const CreateSketchbookSchema = z.object({
  title: z.string({ error: "title is required" }).min(1, "title is required").max(140, "title must be 140 characters or fewer"),
  description: z.string().max(16000, "description must be 16000 characters or fewer").optional(),
  images: z.array(z.string().url("each image must be a valid URL").max(2048, "image URL must be 2048 characters or fewer")).optional(),
});

async function getAuthenticatedUserId(): Promise<string | null> {
  const session = await auth();
  if (!session?.user?.email) return null;

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  });

  return user?.id ?? null;
}

// GET /api/sketchbooks — list user's sketchbooks
export async function GET() {
  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sketchbooks = await prisma.sketchbook.findMany({
    where: { userId },
    include: { listings: true },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json(sketchbooks);
}

// POST /api/sketchbooks — create a new sketchbook entry
export async function POST(request: NextRequest) {
  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const result = CreateSketchbookSchema.safeParse(body);
  if (!result.success) {
    return NextResponse.json(
      { error: result.error.issues[0].message, fields: result.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { title, description, images } = result.data;

  const sketchbook = await prisma.sketchbook.create({
    data: {
      userId,
      title,
      description: description ?? null,
      images: images ?? [],
    },
  });

  return NextResponse.json(sketchbook, { status: 201 });
}
