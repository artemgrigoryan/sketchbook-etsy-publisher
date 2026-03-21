import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import Link from "next/link";
import { signOut } from "@/lib/auth";
import DashboardClient from "./DashboardClient";

export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user?.email) {
    redirect("/auth/signin");
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, name: true },
  });

  if (!user) redirect("/auth/signin");

  const PAGE_SIZE = 20;

  const rawSketchbooks = await prisma.sketchbook.findMany({
    where: { userId: user.id },
    include: { listings: { orderBy: { createdAt: "desc" }, take: 1 }, images: true },
    orderBy: { createdAt: "desc" },
    take: PAGE_SIZE + 1,
  });

  const hasMore = rawSketchbooks.length > PAGE_SIZE;
  const page = hasMore ? rawSketchbooks.slice(0, PAGE_SIZE) : rawSketchbooks;
  const nextCursor = hasMore ? page[page.length - 1].id : null;

  const data = page.map((s) => {
    const listing = s.listings[0] ?? null;
    return {
      id: s.id,
      title: s.title,
      description: s.description,
      images: s.images.map((img) => img.url),
      createdAt: s.createdAt.toISOString(),
      status: listing?.status ?? "draft",
      price: listing?.price ?? null,
      etsyListingId: listing?.etsyListingId ?? null,
    };
  });

  return (
    <div className="flex flex-col min-h-full" style={{ background: "var(--color-ink-50)" }}>
      {/* Nav */}
      <header
        className="flex items-center justify-between px-8 py-4 gap-4"
        style={{ background: "var(--color-parchment)", borderBottom: "1px solid var(--color-ink-200)" }}
      >
        <Link
          href="/dashboard"
          className="text-xl font-bold tracking-tight"
          style={{ fontFamily: "var(--font-playfair), Georgia, serif", color: "var(--color-clay-700)" }}
        >
          SketchPublish
        </Link>
        <div className="flex items-center gap-4">
          <Link
            href="/upload"
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold text-white transition-colors"
            style={{ background: "var(--color-clay-700)" }}
          >
            <span aria-hidden="true">+</span> New Sketchbook
          </Link>
          <Link
            href="/settings/templates"
            className="text-sm font-medium px-3 py-2 rounded-lg transition-colors"
            style={{ color: "var(--color-ink-600)" }}
          >
            Templates
          </Link>
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/" });
            }}
          >
            <button
              type="submit"
              className="flex items-center gap-1 text-sm font-medium px-3 py-2 rounded-lg transition-colors"
              style={{ color: "var(--color-ink-600)" }}
              aria-label="Sign out"
            >
              <span aria-hidden="true">👤</span> Sign out
            </button>
          </form>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8">
        <h1 className="text-2xl font-bold mb-6" style={{ fontFamily: "var(--font-playfair), Georgia, serif", color: "var(--color-ink-900)" }}>
          My Sketchbooks
        </h1>
        <DashboardClient
          initialSketchbooks={data}
          initialNextCursor={nextCursor}
          initialHasMore={hasMore}
          userName={user.name ?? "Artist"}
        />
      </main>
    </div>
  );
}
