import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import UploadClient from "./UploadClient";

export default async function UploadPage() {
  const session = await auth();
  if (!session?.user?.email) {
    redirect("/auth/signin?callbackUrl=/upload");
  }

  return (
    <div className="flex flex-col min-h-full" style={{ background: "var(--color-ink-50)" }}>
      <UploadClient />
    </div>
  );
}
