import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock @vercel/blob
vi.mock("@vercel/blob", () => ({
  put: vi.fn(),
}));

// Mock fs/promises for local fallback
vi.mock("fs/promises", () => ({
  writeFile: vi.fn().mockResolvedValue(undefined),
  mkdir: vi.fn().mockResolvedValue(undefined),
}));

import { put } from "@vercel/blob";
import { saveImageLocally } from "@/lib/storage";

const mockPut = vi.mocked(put);

function makeFile(name = "photo.jpg", type = "image/jpeg", size = 1024): File {
  return new File([new Uint8Array(size).fill(0xff)], name, { type });
}

const SKETCHBOOK_ID = "sb-test-123";

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.BLOB_READ_WRITE_TOKEN;
});

afterEach(() => {
  delete process.env.BLOB_READ_WRITE_TOKEN;
});

describe("saveImageLocally — cloud path (BLOB_READ_WRITE_TOKEN set)", () => {
  beforeEach(() => {
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test_token";
  });

  it("calls put with the correct pathname prefix", async () => {
    mockPut.mockResolvedValue({
      url: "https://blob.vercel-storage.com/uploads/sb-test-123/12345-abc.jpg",
    } as any);

    const file = makeFile("photo.jpg", "image/jpeg", 2048);
    await saveImageLocally(SKETCHBOOK_ID, file);

    expect(mockPut).toHaveBeenCalledOnce();
    const [pathname] = mockPut.mock.calls[0];
    expect(pathname).toMatch(/^uploads\/sb-test-123\//);
    expect(pathname).toMatch(/\.jpg$/);
  });

  it("passes access: public and correct contentType", async () => {
    mockPut.mockResolvedValue({ url: "https://blob.vercel-storage.com/x.png" } as any);

    const file = makeFile("art.png", "image/png", 512);
    await saveImageLocally(SKETCHBOOK_ID, file);

    const [, , opts] = mockPut.mock.calls[0];
    expect(opts).toMatchObject({ access: "public", contentType: "image/png" });
  });

  it("returns url from blob result, preserving original filename, size, mimeType", async () => {
    const blobUrl = "https://blob.vercel-storage.com/uploads/sb-test-123/xyz.jpg";
    mockPut.mockResolvedValue({ url: blobUrl } as any);

    const file = makeFile("photo.jpg", "image/jpeg", 1024);
    const result = await saveImageLocally(SKETCHBOOK_ID, file);

    expect(result.url).toBe(blobUrl);
    expect(result.filename).toBe("photo.jpg");
    expect(result.size).toBe(1024);
    expect(result.mimeType).toBe("image/jpeg");
  });

  it("generates unique pathnames for each call", async () => {
    mockPut
      .mockResolvedValueOnce({ url: "https://blob.vercel-storage.com/a.jpg" } as any)
      .mockResolvedValueOnce({ url: "https://blob.vercel-storage.com/b.jpg" } as any);

    const file1 = makeFile("a.jpg", "image/jpeg");
    const file2 = makeFile("b.jpg", "image/jpeg");

    await saveImageLocally(SKETCHBOOK_ID, file1);
    await saveImageLocally(SKETCHBOOK_ID, file2);

    const path1 = mockPut.mock.calls[0][0] as string;
    const path2 = mockPut.mock.calls[1][0] as string;
    expect(path1).not.toBe(path2);
  });
});

describe("saveImageLocally — local fallback (no BLOB_READ_WRITE_TOKEN)", () => {
  it("does not call put when token is absent", async () => {
    const { writeFile, mkdir } = await import("fs/promises");

    const file = makeFile("photo.jpg", "image/jpeg", 512);
    const result = await saveImageLocally(SKETCHBOOK_ID, file);

    expect(mockPut).not.toHaveBeenCalled();
    expect(mkdir).toHaveBeenCalled();
    expect(writeFile).toHaveBeenCalled();
    expect(result.url).toMatch(/^\/uploads\/sb-test-123\//);
    expect(result.filename).toBe("photo.jpg");
  });

  it("returns a local URL path for the fallback", async () => {
    const file = makeFile("sketch.webp", "image/webp", 256);
    const result = await saveImageLocally(SKETCHBOOK_ID, file);

    expect(result.url).toMatch(/^\/uploads\/sb-test-123\/.*\.webp$/);
    expect(result.mimeType).toBe("image/webp");
  });
});
