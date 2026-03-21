import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect, notFound } from "next/navigation";
import PreviewClient from "./PreviewClient";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function PreviewPage({ params }: Props) {
  const session = await auth();
  if (!session?.user?.email) {
    redirect("/auth/signin");
  }

  const { id } = await params;

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, name: true, etsyShopId: true },
  });
  if (!user) redirect("/auth/signin");

  const sketchbook = await prisma.sketchbook.findFirst({
    where: { id, userId: user.id },
    include: { images: true },
  });
  if (!sketchbook) notFound();

  // Progressive disclosure: only show "Use Template" if user has published at least 1 listing
  const publishedCount = await prisma.etsyListing.count({
    where: { sketchbook: { userId: user.id }, status: "published" },
  });

  return (
    <div className="flex flex-col min-h-full" style={{ background: "var(--color-ink-50)" }}>
      <PreviewClient
        sketchbook={{
          id: sketchbook.id,
          title: sketchbook.title,
          description: sketchbook.description,
          images: sketchbook.images.map((img) => img.url),
        }}
        shopName={user.name ?? "Your Shop"}
        hasPublishedListing={publishedCount > 0}
      />
    </div>
  );
}
