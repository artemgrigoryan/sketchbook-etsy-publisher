import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

// Etsy title limit: 140 chars, description: 16000 chars
const CreateSketchbookSchema = z.object({
  title: z.string({ error: "title is required" }).min(1, "title is required").max(140, "title must be 140 characters or fewer"),
  description: z.string().max(16000, "description must be 16000 characters or fewer").optional(),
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

// GET /api/sketchbooks — list user's sketchbooks (cursor-based pagination)
// Query params:
//   cursor  — ID of the last item from the previous page (exclusive)
//   limit   — number of items per page (default: 20, max: 100)
// Response: { data: Sketchbook[], nextCursor: string | null, hasMore: boolean }
export async function GET(request: NextRequest) {
  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = request.nextUrl;
  const cursor = searchParams.get("cursor") ?? undefined;
  const limitParam = parseInt(searchParams.get("limit") ?? String(DEFAULT_LIMIT), 10);
  const limit = isNaN(limitParam) || limitParam < 1 ? DEFAULT_LIMIT : Math.min(limitParam, MAX_LIMIT);

  const sketchbooks = await prisma.sketchbook.findMany({
    where: { userId },
    include: { listings: true, images: true },
    orderBy: { createdAt: "desc" },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });

  const hasMore = sketchbooks.length > limit;
  const data = hasMore ? sketchbooks.slice(0, limit) : sketchbooks;
  const nextCursor = hasMore ? data[data.length - 1].id : null;

  return NextResponse.json({ data, nextCursor, hasMore });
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

  const { title, description } = result.data;

  const sketchbook = await prisma.sketchbook.create({
    data: {
      userId,
      title,
      description: description ?? null,
    },
  });

  return NextResponse.json(sketchbook, { status: 201 });
}
