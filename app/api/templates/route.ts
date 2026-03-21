import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

const CreateTemplateSchema = z.object({
  name: z.string().min(1).max(100),
  price: z.number().positive().optional(),
  quantity: z.number().int().min(1).max(999).optional().default(1),
  shippingProfileId: z.number().int().positive().optional(),
  taxonomyId: z.number().int().positive().optional().default(2078),
  whoMade: z.enum(["i_did", "someone_else", "collective"]).optional().default("i_did"),
  whenMade: z.string().optional().default("2020_2024"),
  tags: z.array(z.string().min(1).max(45)).max(13).optional().default([]),
}).strict();

// GET /api/templates — list current user's templates
export async function GET() {
  const session = await auth();
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await prisma.user.findUnique({ where: { email: session.user.email } });
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

  const templates = await prisma.listingTemplate.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ templates });
}

// POST /api/templates — create a new template
export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await prisma.user.findUnique({ where: { email: session.user.email } });
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const result = CreateTemplateSchema.safeParse(rawBody);
  if (!result.success) {
    return NextResponse.json(
      { error: result.error.issues[0].message, fields: result.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { name, price, quantity, shippingProfileId, taxonomyId, whoMade, whenMade, tags } = result.data;

  const template = await prisma.listingTemplate.create({
    data: {
      userId: user.id,
      name,
      price: price ?? null,
      quantity,
      shippingProfileId: shippingProfileId ?? null,
      taxonomyId,
      whoMade,
      whenMade,
      tags,
    },
  });

  return NextResponse.json({ template }, { status: 201 });
}
