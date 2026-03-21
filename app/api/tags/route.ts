import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// GET /api/tags — return user's tag history for autocomplete
// Query params:
//   q — prefix filter (case-insensitive, optional)
//   limit — max results (default: 20, max: 50)
// Response: { tags: { tag: string; usageCount: number }[] }
export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  });

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const { searchParams } = request.nextUrl;
  const q = searchParams.get("q") ?? "";
  const limitParam = parseInt(searchParams.get("limit") ?? "20", 10);
  const limit = isNaN(limitParam) || limitParam < 1 ? 20 : Math.min(limitParam, 50);

  const tags = await prisma.userTag.findMany({
    where: {
      userId: user.id,
      ...(q ? { tag: { startsWith: q, mode: "insensitive" } } : {}),
    },
    orderBy: [{ usageCount: "desc" }, { tag: "asc" }],
    take: limit,
    select: { tag: true, usageCount: true },
  });

  return NextResponse.json({ tags });
}
