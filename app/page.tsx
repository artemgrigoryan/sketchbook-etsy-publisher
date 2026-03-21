import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import Link from "next/link";

export default async function Home() {
  const session = await auth();
  if (session?.user) {
    redirect("/dashboard");
  }

  return (
    <div className="flex flex-col min-h-full" style={{ background: "var(--color-ink-50)" }}>
      {/* Nav */}
      <header className="flex items-center justify-between px-8 py-5" style={{ background: "var(--color-parchment)", borderBottom: "1px solid var(--color-ink-200)" }}>
        <span className="text-2xl font-bold tracking-tight" style={{ fontFamily: "var(--font-playfair), Georgia, serif", color: "var(--color-clay-700)" }}>
          SketchPublish
        </span>
        <Link
          href="/auth/signin"
          className="text-sm font-medium px-4 py-2 rounded-lg transition-colors"
          style={{ color: "var(--color-clay-700)", background: "var(--color-clay-100)", border: "1px solid var(--color-clay-700)" }}
        >
          Sign in
        </Link>
      </header>

      {/* Hero */}
      <main className="flex flex-1 flex-col items-center justify-center text-center px-6 py-24 gap-8">
        <div className="space-y-4 max-w-xl">
          <p className="text-5xl" aria-hidden="true">✏️</p>
          <h1 className="text-5xl font-bold leading-tight" style={{ fontFamily: "var(--font-playfair), Georgia, serif", color: "var(--color-ink-900)" }}>
            Your art.<br />Your store.
          </h1>
          <p className="text-lg leading-relaxed" style={{ color: "var(--color-ink-600)" }}>
            Publish your sketchbooks to Etsy in minutes.
            No copy-paste. No CSV. Just upload and go.
          </p>
        </div>

        <Link
          href="/auth/signin"
          className="inline-flex items-center gap-3 px-8 py-4 rounded-xl text-white font-semibold text-lg transition-colors shadow-md"
          style={{ background: "var(--color-clay-700)" }}
        >
          <span>📦</span>
          Continue with Etsy
        </Link>

        {/* Feature cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 max-w-2xl mt-8 w-full">
          {[
            { icon: "📁", title: "Upload sketchbooks", desc: "Drag-and-drop your images in seconds" },
            { icon: "👁️", title: "Preview your listing", desc: "See exactly how it looks on Etsy before publishing" },
            { icon: "🚀", title: "Publish instantly", desc: "One click sends your listing live to your Etsy store" },
          ].map((f) => (
            <div
              key={f.title}
              className="flex flex-col items-center gap-2 p-6 rounded-xl text-center"
              style={{ background: "var(--color-parchment)", border: "1px solid var(--color-ink-200)" }}
            >
              <span className="text-3xl" aria-hidden="true">{f.icon}</span>
              <h2 className="font-semibold text-base" style={{ color: "var(--color-ink-900)" }}>{f.title}</h2>
              <p className="text-sm" style={{ color: "var(--color-ink-600)" }}>{f.desc}</p>
            </div>
          ))}
        </div>
      </main>

      <footer className="text-center py-6 text-sm" style={{ color: "var(--color-ink-600)", borderTop: "1px solid var(--color-ink-200)" }}>
        © {new Date().getFullYear()} SketchPublish
      </footer>
    </div>
  );
}
