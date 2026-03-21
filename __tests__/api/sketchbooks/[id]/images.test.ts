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

vi.mock("@/lib/storage", () => ({
  saveImageLocally: vi.fn(),
}));

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { saveImageLocally } from "@/lib/storage";
import { POST } from "@/app/api/sketchbooks/[id]/images/route";

const mockAuth = vi.mocked(auth);
const mockPrisma = prisma as unknown as ReturnType<typeof mockDeep<PrismaClient>>;
const mockSaveImage = vi.mocked(saveImageLocally);

function makeParams(id: string) {
  return { params: Promise.resolve({ id }) };
}

function makeUploadRequest(sketchbookId: string, file?: File) {
  const formData = new FormData();
  if (file) formData.append("image", file);
  return new NextRequest(
    `http://localhost/api/sketchbooks/${sketchbookId}/images`,
    { method: "POST", body: formData }
  );
}

function makeJpegFile(name = "photo.jpg", sizeBytes = 1024): File {
  const bytes = new Uint8Array(sizeBytes).fill(0xff);
  return new File([bytes], name, { type: "image/jpeg" });
}

const authedUser = { id: "user-1" };
const sketchbookWithSpace = {
  id: "sb-1",
  userId: "user-1",
  images: [{ id: "img-existing" }],
};
const sketchbookEmpty = {
  id: "sb-1",
  userId: "user-1",
  images: [],
};

beforeEach(() => {
  mockReset(mockPrisma);
  vi.clearAllMocks();
});

describe("POST /api/sketchbooks/[id]/images", () => {
  it("returns 401 when unauthenticated", async () => {
    mockAuth.mockResolvedValue(null as any);

    const res = await POST(makeUploadRequest("sb-1", makeJpegFile()), makeParams("sb-1"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 401 when session has no email", async () => {
    mockAuth.mockResolvedValue({ user: {} } as any);

    const res = await POST(makeUploadRequest("sb-1", makeJpegFile()), makeParams("sb-1"));
    expect(res.status).toBe(401);
  });

  it("returns 404 when user not found in DB", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(null);

    const res = await POST(makeUploadRequest("sb-1", makeJpegFile()), makeParams("sb-1"));
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toMatch(/user not found/i);
  });

  it("returns 404 when sketchbook not found", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(authedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue(null);

    const res = await POST(makeUploadRequest("sb-1", makeJpegFile()), makeParams("sb-1"));
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toMatch(/sketchbook not found/i);
  });

  it("returns 400 when image field is missing", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(authedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue(sketchbookEmpty as any);

    const formData = new FormData(); // no image field
    const req = new NextRequest("http://localhost/api/sketchbooks/sb-1/images", {
      method: "POST",
      body: formData,
    });
    const res = await POST(req, makeParams("sb-1"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/image field is required/i);
  });

  it("returns 422 when file type is unsupported", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(authedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue(sketchbookEmpty as any);

    const gifFile = new File([new Uint8Array(100)], "anim.gif", { type: "image/gif" });
    const res = await POST(makeUploadRequest("sb-1", gifFile), makeParams("sb-1"));
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toMatch(/unsupported image format/i);
  });

  it("returns 422 when file exceeds 10 MB", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(authedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue(sketchbookEmpty as any);

    const bigFile = new File([new Uint8Array(11 * 1024 * 1024)], "big.jpg", { type: "image/jpeg" });
    const res = await POST(makeUploadRequest("sb-1", bigFile), makeParams("sb-1"));
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toMatch(/10 mb/i);
  });

  it("returns 422 when sketchbook already has 10 images", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(authedUser as any);
    const fullSketchbook = {
      id: "sb-1",
      userId: "user-1",
      images: Array.from({ length: 10 }, (_, i) => ({ id: `img-${i}` })),
    };
    mockPrisma.sketchbook.findFirst.mockResolvedValue(fullSketchbook as any);

    const res = await POST(makeUploadRequest("sb-1", makeJpegFile()), makeParams("sb-1"));
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toMatch(/maximum 10 images/i);
  });

  it("successfully uploads a JPEG and returns image metadata", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(authedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue(sketchbookEmpty as any);

    const stored = {
      url: "/uploads/sb-1/1234567890-abc.jpg",
      filename: "photo.jpg",
      size: 1024,
      mimeType: "image/jpeg",
    };
    mockSaveImage.mockResolvedValue(stored);

    const createdImage = { id: "img-new", sketchbookId: "sb-1", ...stored, createdAt: new Date() };
    mockPrisma.sketchbookImage.create.mockResolvedValue(createdImage as any);

    const file = makeJpegFile("photo.jpg", 1024);
    const res = await POST(makeUploadRequest("sb-1", file), makeParams("sb-1"));
    expect(res.status).toBe(201);

    const body = await res.json();
    expect(body.id).toBe("img-new");
    expect(body.url).toBe(stored.url);
    expect(body.filename).toBe("photo.jpg");

    expect(mockSaveImage).toHaveBeenCalledWith("sb-1", expect.any(File));
    expect(mockPrisma.sketchbookImage.create).toHaveBeenCalledWith({
      data: {
        sketchbookId: "sb-1",
        url: stored.url,
        filename: stored.filename,
        size: stored.size,
        mimeType: stored.mimeType,
      },
    });
  });

  it("accepts PNG files", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(authedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue(sketchbookEmpty as any);
    mockSaveImage.mockResolvedValue({ url: "/uploads/sb-1/x.png", filename: "art.png", size: 512, mimeType: "image/png" });
    mockPrisma.sketchbookImage.create.mockResolvedValue({ id: "img-png" } as any);

    const pngFile = new File([new Uint8Array(512)], "art.png", { type: "image/png" });
    const res = await POST(makeUploadRequest("sb-1", pngFile), makeParams("sb-1"));
    expect(res.status).toBe(201);
  });

  it("accepts WebP files", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(authedUser as any);
    mockPrisma.sketchbook.findFirst.mockResolvedValue(sketchbookEmpty as any);
    mockSaveImage.mockResolvedValue({ url: "/uploads/sb-1/x.webp", filename: "art.webp", size: 512, mimeType: "image/webp" });
    mockPrisma.sketchbookImage.create.mockResolvedValue({ id: "img-webp" } as any);

    const webpFile = new File([new Uint8Array(512)], "art.webp", { type: "image/webp" });
    const res = await POST(makeUploadRequest("sb-1", webpFile), makeParams("sb-1"));
    expect(res.status).toBe(201);
  });

  it("allows upload when sketchbook has 9 images (one slot remaining)", async () => {
    mockAuth.mockResolvedValue({ user: { email: "test@example.com" } } as any);
    mockPrisma.user.findUnique.mockResolvedValue(authedUser as any);
    const sketchbook9 = {
      id: "sb-1",
      userId: "user-1",
      images: Array.from({ length: 9 }, (_, i) => ({ id: `img-${i}` })),
    };
    mockPrisma.sketchbook.findFirst.mockResolvedValue(sketchbook9 as any);
    mockSaveImage.mockResolvedValue({ url: "/uploads/sb-1/x.jpg", filename: "a.jpg", size: 100, mimeType: "image/jpeg" });
    mockPrisma.sketchbookImage.create.mockResolvedValue({ id: "img-10" } as any);

    const res = await POST(makeUploadRequest("sb-1", makeJpegFile()), makeParams("sb-1"));
    expect(res.status).toBe(201);
  });
});
