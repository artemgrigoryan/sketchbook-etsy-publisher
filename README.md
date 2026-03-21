# Sketchbook to Etsy Publisher

A Next.js 15 web app that lets artists manage their sketchbooks and publish them directly to their Etsy store.

## Tech Stack

- **Framework**: Next.js 15 (App Router, TypeScript)
- **Styling**: Tailwind CSS
- **Database**: PostgreSQL via Prisma ORM
- **Auth**: NextAuth.js with Etsy OAuth 2.0 PKCE

## Prerequisites

- Node.js 18+
- PostgreSQL database
- Etsy developer account and app credentials

## Local Setup

### 1. Clone and install dependencies

```bash
git clone <repo-url>
cd sketchbook-etsy-publisher
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

Required variables:

| Variable | Description |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `NEXTAUTH_URL` | App URL (e.g. `http://localhost:3000`) |
| `NEXTAUTH_SECRET` | Random secret — generate with `openssl rand -base64 32` |
| `ETSY_CLIENT_ID` | From your Etsy developer app |
| `ETSY_CLIENT_SECRET` | From your Etsy developer app |

### 3. Set up Etsy OAuth app

1. Go to [Etsy Developer Portal](https://www.etsy.com/developers/your-apps)
2. Create a new app
3. Set the OAuth redirect URI to: `http://localhost:3000/api/auth/callback/etsy`
4. Copy the Client ID and Client Secret to your `.env`

### 4. Set up the database

```bash
# Run migrations to create tables
npx prisma migrate dev --name init

# (Optional) Open Prisma Studio to inspect data
npx prisma studio
```

### 5. Run the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## API Routes

### Authentication

| Method | Path | Description |
|---|---|---|
| GET | `/api/auth/signin` | Initiate Etsy OAuth sign-in |
| GET | `/api/auth/callback/etsy` | OAuth callback (handled by NextAuth) |

### Sketchbooks

All routes require authentication.

| Method | Path | Description |
|---|---|---|
| GET | `/api/sketchbooks` | List all sketchbooks for the authenticated user |
| POST | `/api/sketchbooks` | Create a new sketchbook entry |
| POST | `/api/sketchbooks/:id/publish` | Publish a sketchbook as a live Etsy listing (3-step: draft → upload images → activate) |

#### POST /api/sketchbooks — body

```json
{
  "title": "Spring Collection 2024",
  "description": "A collection of watercolor sketches",
  "images": ["https://example.com/img1.jpg", "https://example.com/img2.jpg"]
}
```

#### POST /api/sketchbooks/:id/publish — body

| Field | Type | Required | Description |
|---|---|---|---|
| `price` | number | **yes** | Listing price in USD (positive) |
| `shippingProfileId` | integer | **yes** | Etsy shipping profile ID — must exist in your Etsy shop. Find yours via Etsy Shop Manager > Settings > Shipping settings. |
| `quantity` | integer | no | Number of items available (default: 1) |

```json
{
  "price": 29.99,
  "shippingProfileId": 12345678,
  "quantity": 1
}
```

> **3-step publish flow:** Listings are published via Etsy's required 3-step process: (1) create draft with `state=draft`, (2) upload each sketchbook image to the draft listing, (3) activate with `PATCH state=active`. If image upload or activation fails, the orphaned draft is deleted automatically. The listing type is `fixed` (not auction) and currency is USD. Required Etsy OAuth scope: `listings_w`.

## Database Schema

```
User
  id, email, name
  etsyAccessToken, etsyRefreshToken, etsyTokenExpiry

Sketchbook
  id, userId, title, description, images[]

EtsyListing
  id, sketchbookId, etsyListingId, status, price, publishedAt
```

## Deployment

### Prerequisites
- GitHub repo connected to Vercel
- PostgreSQL database (Neon, Supabase, or Vercel Postgres)
- Etsy developer API credentials

### Environment Variables
Copy `.env.example` and fill in values. For production, set these in the Vercel dashboard.

| Variable | Description |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `NEXTAUTH_SECRET` | Generate with `openssl rand -base64 32` — unique per environment |
| `NEXTAUTH_URL` | Production URL (production only), e.g. `https://sketchbook.example.com` |
| `ETSY_CLIENT_ID` | From Etsy developer dashboard |
| `ETSY_CLIENT_SECRET` | From Etsy developer dashboard |

### Database Migrations
- Local: `npm run db:migrate`
- Production: runs automatically during Vercel build (`prisma migrate deploy`)

### CI/CD
- PRs trigger: typecheck + tests + build (GitHub Actions)
- PRs get: Vercel preview deployment URL
- Merge to main: automatic production deploy via Vercel
