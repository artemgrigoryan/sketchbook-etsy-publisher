import { describe, it, expect, vi, beforeEach } from "vitest";
import { mockDeep, mockReset } from "vitest-mock-extended";
import type { PrismaClient } from "@prisma/client";
import { NextRequest } from "next/server";

// Mock auth and prisma before importing routes
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: mockDeep<PrismaClient>(),
}));

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { GET, POST } from "@/app/api/sketchbooks/route";

const mockAuth = vi.mocked(auth);
const mockPrisma = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;

beforeEach(() => {
  mockReset(mockPrisma);
  vi.clearAllMocks();
});

describe("GET /api/sketchbooks", () => {
  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null as any);

    const res = await GET();
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 401 when session has no email", async () => {
    mockAuth.mockResolvedValue({ user: {} } as any);

    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("returns 401 when user not found in DB", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(null);

    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("returns sketchbooks for authenticated user", async () => {
    const userId = "user-123";
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: userId } as any);
    const sketchbooks = [
      { id: "sb-1", userId, title: "My Sketchbook", listings: [] },
    ];
    mockPrisma.sketchbook.findMany.mockResolvedValue(sketchbooks as any);

    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual(sketchbooks);
    expect(mockPrisma.sketchbook.findMany).toHaveBeenCalledWith({
      where: { userId },
      include: { listings: true },
      orderBy: { createdAt: "desc" },
    });
  });

  it("returns empty array when user has no sketchbooks", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: "user-123" } as any);
    mockPrisma.sketchbook.findMany.mockResolvedValue([]);

    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual([]);
  });
});

describe("POST /api/sketchbooks", () => {
  function makeRequest(body: unknown) {
    return new NextRequest("http://localhost/api/sketchbooks", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
  }

  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null as any);

    const res = await POST(makeRequest({ title: "Test" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 when title is missing", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: "user-123" } as any);

    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/title/i);
  });

  it("returns 400 when title is not a string", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: "user-123" } as any);

    const res = await POST(makeRequest({ title: 42 }));
    expect(res.status).toBe(400);
  });

  it("creates sketchbook with title only", async () => {
    const userId = "user-123";
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: userId } as any);
    const created = { id: "sb-new", userId, title: "My Art", description: null, images: [] };
    mockPrisma.sketchbook.create.mockResolvedValue(created as any);

    const res = await POST(makeRequest({ title: "My Art" }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toEqual(created);
    expect(mockPrisma.sketchbook.create).toHaveBeenCalledWith({
      data: { userId, title: "My Art", description: null, images: [] },
    });
  });

  it("creates sketchbook with all fields", async () => {
    const userId = "user-123";
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: userId } as any);
    const created = {
      id: "sb-new",
      userId,
      title: "My Art",
      description: "A collection",
      images: ["https://example.com/img1.png"],
    };
    mockPrisma.sketchbook.create.mockResolvedValue(created as any);

    const res = await POST(makeRequest({
      title: "My Art",
      description: "A collection",
      images: ["https://example.com/img1.png"],
    }));
    expect(res.status).toBe(201);
    expect(mockPrisma.sketchbook.create).toHaveBeenCalledWith({
      data: {
        userId,
        title: "My Art",
        description: "A collection",
        images: ["https://example.com/img1.png"],
      },
    });
  });

  it("returns 400 when images is not an array", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: "user-123" } as any);

    const res = await POST(makeRequest({ title: "Art", images: "not-array" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 when title exceeds 140 characters", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: "user-123" } as any);

    const res = await POST(makeRequest({ title: "a".repeat(141) }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/140/);
  });

  it("returns 400 when description exceeds 16000 characters", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: "user-123" } as any);

    const res = await POST(makeRequest({ title: "Art", description: "x".repeat(16001) }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/16000/);
  });

  it("returns 400 when body is not valid JSON", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: "user-123" } as any);

    const request = new NextRequest("http://localhost/api/sketchbooks", {
      method: "POST",
      body: "not-json",
      headers: { "Content-Type": "application/json" },
    });
    const res = await POST(request);
    expect(res.status).toBe(400);
  });
});
