import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect, notFound } from "next/navigation";
import ConfirmClient from "./ConfirmClient";

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ listingId?: string }>;
}

export default async function ConfirmPage({ params, searchParams }: Props) {
  const session = await auth();
  if (!session?.user?.email) {
    redirect("/auth/signin");
  }

  const { id } = await params;
  const { listingId } = await searchParams;

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  });
  if (!user) redirect("/auth/signin");

  const sketchbook = await prisma.sketchbook.findFirst({
    where: { id, userId: user.id },
    include: {
      listings: {
        where: { status: "published" },
        orderBy: { publishedAt: "desc" },
        take: 1,
      },
      images: true,
    },
  });
  if (!sketchbook) notFound();

  const listing = sketchbook.listings[0];
  const etsyListingId = listing?.etsyListingId ?? listingId ?? null;
  const price = listing?.price ?? null;

  return (
    <div className="flex flex-col min-h-full" style={{ background: "var(--color-ink-50)" }}>
      <ConfirmClient
        sketchbook={{
          id: sketchbook.id,
          title: sketchbook.title,
          images: sketchbook.images.map((img) => img.url),
          price,
          etsyListingId,
        }}
      />
    </div>
  );
}
