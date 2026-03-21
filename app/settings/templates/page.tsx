import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import Link from "next/link";
import TemplatesClient from "./TemplatesClient";

export default async function TemplatesSettingsPage() {
  const session = await auth();
  if (!session?.user?.email) {
    redirect("/auth/signin");
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, name: true },
  });
  if (!user) redirect("/auth/signin");

  const templates = await prisma.listingTemplate.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
  });

  const templateData = templates.map((t) => ({
    id: t.id,
    name: t.name,
    price: t.price,
    quantity: t.quantity,
    shippingProfileId: t.shippingProfileId,
    taxonomyId: t.taxonomyId,
    whoMade: t.whoMade,
    whenMade: t.whenMade,
    tags: t.tags,
  }));

  return (
    <div className="flex flex-col min-h-full" style={{ background: "var(--color-ink-50)" }}>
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
        <nav className="flex items-center gap-4 text-sm">
          <Link href="/dashboard" className="font-medium" style={{ color: "var(--color-ink-600)" }}>
            ← Gallery
          </Link>
        </nav>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-6 py-8">
        <h1
          className="text-2xl font-bold mb-2"
          style={{ fontFamily: "var(--font-playfair), Georgia, serif", color: "var(--color-ink-900)" }}
        >
          Listing Templates
        </h1>
        <p className="text-sm mb-8" style={{ color: "var(--color-ink-600)" }}>
          Saved templates let you pre-fill publish settings on future listings. Manage them here.
        </p>
        <TemplatesClient initialTemplates={templateData} />
      </main>
    </div>
  );
}
