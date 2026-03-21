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

function makeGetRequest(params?: Record<string, string>) {
  const url = new URL("http://localhost/api/sketchbooks");
  if (params) {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  }
  return new NextRequest(url);
}

beforeEach(() => {
  mockReset(mockPrisma);
  vi.clearAllMocks();
});

describe("GET /api/sketchbooks", () => {
  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null as any);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 401 when session has no email", async () => {
    mockAuth.mockResolvedValue({ user: {} } as any);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns 401 when user not found in DB", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(null);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns paginated sketchbooks for authenticated user", async () => {
    const userId = "user-123";
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: userId } as any);
    const sketchbooks = [
      { id: "sb-1", userId, title: "My Sketchbook", listings: [] },
    ];
    mockPrisma.sketchbook.findMany.mockResolvedValue(sketchbooks as any);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual(sketchbooks);
    expect(body.hasMore).toBe(false);
    expect(body.nextCursor).toBeNull();
    expect(mockPrisma.sketchbook.findMany).toHaveBeenCalledWith({
      where: { userId },
      include: { listings: true, images: true },
      orderBy: { createdAt: "desc" },
      take: 21, // DEFAULT_LIMIT + 1
    });
  });

  it("returns empty page when user has no sketchbooks", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: "user-123" } as any);
    mockPrisma.sketchbook.findMany.mockResolvedValue([]);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual([]);
    expect(body.hasMore).toBe(false);
    expect(body.nextCursor).toBeNull();
  });

  it("respects custom limit param", async () => {
    const userId = "user-123";
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: userId } as any);
    mockPrisma.sketchbook.findMany.mockResolvedValue([]);

    await GET(makeGetRequest({ limit: "5" }));
    expect(mockPrisma.sketchbook.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 6 }) // 5 + 1
    );
  });

  it("caps limit at 100", async () => {
    const userId = "user-123";
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: userId } as any);
    mockPrisma.sketchbook.findMany.mockResolvedValue([]);

    await GET(makeGetRequest({ limit: "500" }));
    expect(mockPrisma.sketchbook.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 101 }) // MAX_LIMIT + 1
    );
  });

  it("indicates hasMore and returns nextCursor when more pages exist", async () => {
    const userId = "user-123";
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: userId } as any);
    // Return limit+1 items (limit=2, so 3 items → hasMore=true)
    const sketchbooks = [
      { id: "sb-1", userId, title: "A", listings: [] },
      { id: "sb-2", userId, title: "B", listings: [] },
      { id: "sb-3", userId, title: "C", listings: [] }, // extra item
    ];
    mockPrisma.sketchbook.findMany.mockResolvedValue(sketchbooks as any);

    const res = await GET(makeGetRequest({ limit: "2" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(2);
    expect(body.hasMore).toBe(true);
    expect(body.nextCursor).toBe("sb-2");
  });

  it("passes cursor and skip to prisma when cursor param provided", async () => {
    const userId = "user-123";
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: userId } as any);
    mockPrisma.sketchbook.findMany.mockResolvedValue([]);

    await GET(makeGetRequest({ cursor: "sb-10" }));
    expect(mockPrisma.sketchbook.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: { id: "sb-10" }, skip: 1 })
    );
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
    const created = { id: "sb-new", userId, title: "My Art", description: null };
    mockPrisma.sketchbook.create.mockResolvedValue(created as any);

    const res = await POST(makeRequest({ title: "My Art" }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toEqual(created);
    expect(mockPrisma.sketchbook.create).toHaveBeenCalledWith({
      data: { userId, title: "My Art", description: null },
    });
  });

  it("creates sketchbook with title and description", async () => {
    const userId = "user-123";
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue({ id: userId } as any);
    const created = {
      id: "sb-new",
      userId,
      title: "My Art",
      description: "A collection",
    };
    mockPrisma.sketchbook.create.mockResolvedValue(created as any);

    const res = await POST(makeRequest({
      title: "My Art",
      description: "A collection",
    }));
    expect(res.status).toBe(201);
    expect(mockPrisma.sketchbook.create).toHaveBeenCalledWith({
      data: {
        userId,
        title: "My Art",
        description: "A collection",
      },
    });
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
