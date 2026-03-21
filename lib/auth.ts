import NextAuth from "next-auth";
import type { NextAuthConfig, Session } from "next-auth";
import type { JWT } from "next-auth/jwt";
import { prisma } from "./prisma";
import { encrypt } from "./encrypt";

// Fail fast at startup if NEXTAUTH_SECRET is missing or is the insecure placeholder.
// A weak secret allows session JWT forgery — do not allow the app to start without a real value.
if (!process.env.NEXTAUTH_SECRET || process.env.NEXTAUTH_SECRET === "change-me-in-production") {
  throw new Error(
    "NEXTAUTH_SECRET must be set to a strong random value. Generate one with: openssl rand -base64 32"
  );
}

interface EtsyProfile {
  user_id: number;
  login_name: string;
  primary_email: string;
  first_name: string;
  last_name: string;
}

const etsyProvider = {
  id: "etsy",
  name: "Etsy",
  type: "oauth" as const,
  authorization: {
    url: "https://www.etsy.com/oauth/connect",
    params: {
      scope: "listings_r listings_w shops_r shops_w",
      response_type: "code",
    },
  },
  token: "https://api.etsy.com/v3/public/oauth/token",
  userinfo: {
    url: "https://openapi.etsy.com/v3/application/users/me",
    async request({ tokens }: { tokens: { access_token?: string } }) {
      const res = await fetch("https://openapi.etsy.com/v3/application/users/me", {
        headers: {
          Authorization: `Bearer ${tokens.access_token}`,
          "x-api-key": process.env.ETSY_CLIENT_ID!,
        },
      });
      return res.json();
    },
  },
  clientId: process.env.ETSY_CLIENT_ID,
  clientSecret: process.env.ETSY_CLIENT_SECRET,
  checks: ["pkce", "state"],
  profile(profile: EtsyProfile) {
    return {
      id: String(profile.user_id),
      name: `${profile.first_name} ${profile.last_name}`.trim() || profile.login_name,
      email: profile.primary_email,
    };
  },
};

export const authConfig: NextAuthConfig = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  providers: [etsyProvider as any],
  callbacks: {
    async signIn({ user, account }) {
      if (!user.email) return false;

      // Fetch Etsy shop ID during sign-in so the publish route can use it without extra API calls
      let etsyShopId: string | null = null;
      if (account?.access_token) {
        try {
          const shopRes = await fetch(
            "https://openapi.etsy.com/v3/application/users/me/shops",
            {
              headers: {
                Authorization: `Bearer ${account.access_token}`,
                "x-api-key": process.env.ETSY_CLIENT_ID!,
              },
            }
          );
          if (shopRes.ok) {
            const shopData = await shopRes.json();
            const shopId = shopData.results?.[0]?.shop_id;
            if (shopId) etsyShopId = String(shopId);
          }
        } catch {
          // Non-fatal: user can still sign in, publish will show a clear error
        }
      }

      // Encrypt tokens at rest — decrypt in etsy-client.ts when making API calls
      const encryptedAccessToken = account?.access_token ? encrypt(account.access_token) : undefined;
      const encryptedRefreshToken = account?.refresh_token ? encrypt(account.refresh_token) : undefined;

      const etsyUserId = account?.providerAccountId ?? null;

      await prisma.user.upsert({
        where: { email: user.email },
        update: {
          name: user.name,
          etsyUserId,
          etsyAccessToken: encryptedAccessToken,
          etsyRefreshToken: encryptedRefreshToken,
          etsyTokenExpiry: account?.expires_at
            ? new Date(account.expires_at * 1000)
            : null,
          etsyShopId,
        },
        create: {
          email: user.email,
          name: user.name,
          etsyUserId,
          etsyAccessToken: encryptedAccessToken,
          etsyRefreshToken: encryptedRefreshToken,
          etsyTokenExpiry: account?.expires_at
            ? new Date(account.expires_at * 1000)
            : null,
          etsyShopId,
        },
      });

      return true;
    },
    async jwt({ token }) {
      // OAuth tokens are stored encrypted in the database (see signIn callback above).
      // Do not duplicate them in the JWT — the session callback fetches what it needs from the DB.
      return token;
    },
    async session({ session, token }: { session: Session; token: JWT }) {
      const dbUser = session.user?.email
        ? await prisma.user.findUnique({ where: { email: session.user.email } })
        : null;

      if (dbUser) {
        (session as Session & { userId: string }).userId = dbUser.id;
      }

      return session;
    },
  },
  pages: {
    signIn: "/auth/signin",
  },
};

export const { handlers, auth, signIn, signOut } = NextAuth(authConfig);
