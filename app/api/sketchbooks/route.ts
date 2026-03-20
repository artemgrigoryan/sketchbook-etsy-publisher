import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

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

  const body = await request.json();
  const { title, description, images } = body;

  if (!title || typeof title !== "string") {
    return NextResponse.json({ error: "title is required" }, { status: 400 });
  }

  const sketchbook = await prisma.sketchbook.create({
    data: {
      userId,
      title,
      description: description ?? null,
      images: Array.isArray(images) ? images : [],
    },
  });

  return NextResponse.json(sketchbook, { status: 201 });
}
