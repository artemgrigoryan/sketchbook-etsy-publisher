"use client";

import { signIn } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

function SignInForm() {
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get("callbackUrl") ?? "/dashboard";
  const error = searchParams.get("error");

  const errorMessages: Record<string, string> = {
    OAuthSignin: "Could not start the Etsy sign-in flow. Please try again.",
    OAuthCallback: "Error returned from Etsy during sign-in. Please try again.",
    OAuthCreateAccount: "Could not create your account. Please try again.",
    OAuthAccountNotLinked: "This Etsy account is already linked to another user.",
    Default: "An error occurred during sign-in. Please try again.",
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-full px-6" style={{ background: "var(--color-ink-50)" }}>
      {/* Card */}
      <div
        className="w-full max-w-sm rounded-2xl p-8 flex flex-col items-center gap-6 shadow-lg"
        style={{ background: "var(--color-parchment)", border: "1px solid var(--color-ink-200)" }}
      >
        {/* Brand */}
        <div className="text-center space-y-1">
          <p className="text-4xl" aria-hidden="true">✏️</p>
          <h1
            className="text-3xl font-bold"
            style={{ fontFamily: "var(--font-playfair), Georgia, serif", color: "var(--color-clay-700)" }}
          >
            SketchPublish
          </h1>
          <p className="text-sm" style={{ color: "var(--color-ink-600)" }}>
            Sign in to publish your art to Etsy
          </p>
        </div>

        {/* Error banner */}
        {error && (
          <div
            className="w-full rounded-lg px-4 py-3 text-sm"
            role="alert"
            style={{ background: "#FFEBEE", color: "var(--color-error)", border: "1px solid var(--color-error)" }}
          >
            {errorMessages[error] ?? errorMessages.Default}
          </div>
        )}

        {/* Sign-in button */}
        <button
          onClick={() => signIn("etsy", { callbackUrl })}
          className="w-full flex items-center justify-center gap-3 px-6 py-4 rounded-xl text-white font-semibold text-base transition-colors shadow-md"
          style={{ background: "var(--color-clay-700)" }}
          aria-label="Continue with Etsy — opens Etsy OAuth sign-in"
        >
          <span aria-hidden="true">📦</span>
          Continue with Etsy
        </button>

        <p className="text-xs text-center leading-relaxed" style={{ color: "var(--color-ink-600)" }}>
          By signing in you authorise SketchPublish to manage listings
          on your Etsy store. We never post without your confirmation.
        </p>
      </div>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense fallback={
      <div className="flex items-center justify-center min-h-full" style={{ color: "var(--color-ink-600)" }}>
        Loading…
      </div>
    }>
      <SignInForm />
    </Suspense>
  );
}
