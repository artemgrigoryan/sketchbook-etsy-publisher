import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// DELETE /api/auth/etsy — disconnect the user's Etsy account.
// Clears all stored Etsy credentials from the User record.
// The user can reconnect by signing in with Etsy again.
export async function DELETE() {
  const session = await auth();
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true },
  });

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  await prisma.user.update({
    where: { id: user.id },
    data: {
      etsyUserId: null,
      etsyAccessToken: null,
      etsyRefreshToken: null,
      etsyTokenExpiry: null,
      etsyShopId: null,
    },
  });

  return new NextResponse(null, { status: 204 });
}
