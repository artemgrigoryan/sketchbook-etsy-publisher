import { describe, it, expect, vi, beforeEach } from "vitest";
import { mockDeep, mockReset } from "vitest-mock-extended";
import type { PrismaClient } from "@prisma/client";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: mockDeep<PrismaClient>(),
}));

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { GET, DELETE } from "@/app/api/sketchbooks/[id]/route";

const mockAuth = vi.mocked(auth);
const mockPrisma = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

function makeParams(id: string) {
  return { params: Promise.resolve({ id }) };
}

const authedUser = { id: "user-1" };

const sketchbook = {
  id: "sb-1",
  userId: "user-1",
  title: "My Sketchbook",
  description: "A great one",
  createdAt: new Date(),
  updatedAt: new Date(),
  listings: [],
  images: [],
};

beforeEach(() => {
  mockReset(mockPrisma);
  vi.clearAllMocks();
});

describe("GET /api/sketchbooks/[id]", () => {
  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null as any);

    const res = await GET(new NextRequest("http://localhost/api/sketchbooks/sb-1"), makeParams("sb-1"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 401 when session has no email", async () => {
    mockAuth.mockResolvedValue({ user: {} } as any);

    const res = await GET(new NextRequest("http://localhost/api/sketchbooks/sb-1"), makeParams("sb-1"));
    expect(res.status).toBe(401);
  });

  it("returns 401 when user not found in DB", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(null);

    const res = await GET(new NextRequest("http://localhost/api/sketchbooks/sb-1"), makeParams("sb-1"));
    expect(res.status).toBe(401);
  });

  it("returns 404 when sketchbook not found", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(authedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue(null);

    const res = await GET(new NextRequest("http://localhost/api/sketchbooks/sb-1"), makeParams("sb-1"));
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toMatch(/not found/i);
  });

  it("returns 200 with sketchbook data for authenticated owner", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(authedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue(sketchbook as any);

    const res = await GET(new NextRequest("http://localhost/api/sketchbooks/sb-1"), makeParams("sb-1"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe("sb-1");
    expect(body.title).toBe("My Sketchbook");

    expect(mockPrisma.sketchbook.findFirst).toHaveBeenCalledWith({
      where: { id: "sb-1", userId: "user-1" },
      include: { listings: true, images: true },
    });
  });

  // IDOR: User A cannot read User B's sketchbook
  it("prevents IDOR: returns 404 when sketchbook belongs to another user", async () => {
    mockAuth.mockResolvedValue({ user: { email: "user-a@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: "user-a" } as any);
    // findFirst returns null because WHERE includes userId: "user-a"
    mockPrisma.sketchbook.findFirst.mockResolvedValue(null);

    const res = await GET(new NextRequest("http://localhost/api/sketchbooks/sb-b"), makeParams("sb-b"));
    expect(res.status).toBe(404);
  });
});

describe("DELETE /api/sketchbooks/[id]", () => {
  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null as any);

    const res = await DELETE(new NextRequest("http://localhost/api/sketchbooks/sb-1", { method: "DELETE" }), makeParams("sb-1"));
    expect(res.status).toBe(401);
  });

  it("returns 404 when sketchbook not found", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(authedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue(null);

    const res = await DELETE(new NextRequest("http://localhost/api/sketchbooks/sb-1", { method: "DELETE" }), makeParams("sb-1"));
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toMatch(/not found/i);
  });

  it("deletes the sketchbook and returns 204", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(authedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue({ id: "sb-1" } as any);
    mockPrisma.sketchbook.delete.mockResolvedValue(sketchbook as any);

    const res = await DELETE(new NextRequest("http://localhost/api/sketchbooks/sb-1", { method: "DELETE" }), makeParams("sb-1"));
    expect(res.status).toBe(204);

    expect(mockPrisma.sketchbook.delete).toHaveBeenCalledWith({ where: { id: "sb-1" } });
  });

  // IDOR: User A cannot delete User B's sketchbook
  it("prevents IDOR: returns 404 when sketchbook belongs to another user", async () => {
    mockAuth.mockResolvedValue({ user: { email: "user-a@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: "user-a" } as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue(null);

    const res = await DELETE(new NextRequest("http://localhost/api/sketchbooks/sb-b", { method: "DELETE" }), makeParams("sb-b"));
    expect(res.status).toBe(404);
    expect(mockPrisma.sketchbook.delete).not.toHaveBeenCalled();
  });
});
