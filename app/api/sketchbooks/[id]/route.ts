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

// GET /api/sketchbooks/[id] — get a single sketchbook owned by the authenticated user
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  const sketchbook = await prisma.sketchbook.findFirst({
    where: { id, userId },
    include: { listings: true, images: true },
  });

  if (!sketchbook) {
    return NextResponse.json({ error: "Sketchbook not found" }, { status: 404 });
  }

  return NextResponse.json(sketchbook);
}

// DELETE /api/sketchbooks/[id] — permanently delete a sketchbook owned by the authenticated user
// Cascades to EtsyListing and SketchbookImage records via DB constraints.
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  const sketchbook = await prisma.sketchbook.findFirst({
    where: { id, userId },
    select: { id: true },
  });

  if (!sketchbook) {
    return NextResponse.json({ error: "Sketchbook not found" }, { status: 404 });
  }

  await prisma.sketchbook.delete({ where: { id } });

  return new NextResponse(null, { status: 204 });
}
