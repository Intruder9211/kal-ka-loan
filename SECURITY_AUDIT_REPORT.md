# Security Audit Report — Money Viora (`kalkaloan`)

**Audit Date:** 2026-11-26  
**Standards Referenced:** OWASP Top 10:2025, OWASP ASVS 5.0.0, OWASP Authentication / Session Management / Password Storage / API Security Cheat Sheets  

---

## 1. Project Architecture & Technologies Inspected

* **Framework:** Next.js `16.3.8` (App Router, Server Actions, Route Handlers, `src/proxy.ts`)
* **Frontend:** React `19.2.8`, Tailwind CSS v4, Recharts, Lucide React
* **Authentication:** NextAuth v5 (`next-auth@5.0.0-beta.32`) with Credentials provider, `bcryptjs` (`^3.0.3`), JWT session strategy
* **Database & ORM:** PostgreSQL (Neon) via Prisma (`@prisma/client@^5.22.0`)
* **External Integrations:** Google Gemini (`@google/generative-ai`), Fast2SMS OTP API, Gmail SMTP (`nodemailer`), optional Vercel KV (`@vercel/kv`)
* **Hosting / CI/CD:** No `.github` CI/CD workflows present in repository; local `.env` / `.env.local` configured.

### Threat Model Summary
* **Critical Assets:** Customer PII (names, emails, phones, PAN numbers, income, addresses), loan applications, uploaded identity/income documents, admin credentials, `AUTH_SECRET`, `DATABASE_URL`, `GEMINI_API_KEY`, `FAST2SMS_API_KEY`, `SMTP_PASS`.
* **Entry Points:** Public pages, `/api/auth/*`, `/api/leads`, `/api/otp/*`, `/api/chat`, `/api/track/status`, `/api/theme`, `/api/upload-logo`, `/api/admin/*`, Server Actions (`auth.ts`, `application.ts`, `profile.ts`, `admin.ts`).
* **Trust Boundaries:** Browser ↔ Next.js Proxy (`src/proxy.ts`) ↔ Route Handlers / Server Actions ↔ Prisma / Neon PostgreSQL / Filesystem (`public/uploads`, `src/data/*.json`) / External APIs.

---

## 2. Vulnerabilities Discovered & Severity Ranking

| ID | Severity | Vulnerability | Location | Status |
|---|---|---|---|---|
| **V-01** | **Critical** | Unauthenticated arbitrary file upload & overwrite of `public/logo.png` (no auth, no MIME/magic-byte check, no size limit) | `src/app/api/upload-logo/route.ts` | **Fixed** |
| **V-02** | **Critical** | Missing in-handler admin authorization on `/api/admin/*` mutation routes + arbitrary file upload in `/api/admin/forms/upload` | `src/app/api/admin/{branches,forms,forms/upload,lenders,projects,stamp-duty}/route.ts` | **Fixed** |
| **V-03** | **Critical** | Unauthenticated global theme config modification (`POST /api/theme`) | `src/app/api/theme/route.ts` | **Fixed** |
| **V-04** | **High** | Unauthenticated PII & application enumeration via `startsWith` / `contains` in `/api/track/status` | `src/app/api/track/status/route.ts` | **Fixed** |
| **V-05** | **High** | Horizontal IDOR / data leak in client dashboard when `userPhone` is short (`contains` match on leads) | `src/app/dashboard/page.tsx`, `src/app/dashboard/applications/page.tsx` | **Fixed** |
| **V-06** | **High** | OTP SMS bombing & 4-digit OTP brute-force (no rate limit, no attempt cap, `Math.random()`, plaintext dev log) | `src/app/api/otp/{send,verify}/route.ts`, `src/lib/otp-store.ts` | **Fixed** |
| **V-07** | **High** | Stored XSS & DoS via unvalidated profile image upload (`data:${file.type};base64,...` allowing `image/svg+xml` / oversized files) | `src/app/actions/profile.ts` | **Fixed** |
| **V-08** | **High** | HTML Injection in admin & customer email templates | `src/lib/email-templates.ts` | **Fixed** |
| **V-09** | **High** | Stored XSS risk in blog post rendering (`dangerouslySetInnerHTML` without sanitization) | `src/app/blog/[slug]/page.tsx` | **Fixed** |
| **V-10** | **High** | Missing login/signup rate limiting, non-timing-safe admin credential comparison, missing explicit JWT `maxAge` & cookie flags | `src/auth.ts`, `src/auth.config.ts`, `src/app/actions/auth.ts` | **Fixed** |
| **V-11** | **High** | Unauthenticated AI chat abuse (no rate limit, no payload/history size bounds) & error detail leak | `src/app/api/chat/route.ts` | **Fixed** |
| **V-12** | **High** | Vulnerable `next` (`16.3.8` — Critical SVG Image Optimization RCE & Server Actions DoS) and `zod` (`<4.6.6`) per `npm audit` | `package.json` / `package-lock.json` | **Open (Manual Upgrade)** |
| **V-13** | **Medium** | Missing HTTP security headers (`CSP`, `HSTS`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`) | `next.config.ts` | **Fixed** |
| **V-14** | **Medium** | Proxy middleware redirecting API routes to HTML login pages instead of `401`/`403` JSON | `src/proxy.ts` | **Fixed** |
| **V-15** | **Medium** | Raw Prisma/internal error messages returned to clients & missing Zod validation / mass-assignment protection | `src/app/actions/application.ts`, `src/app/actions/admin.ts`, `src/app/api/leads/route.ts`, `/api/admin/*` | **Fixed** |
| **V-16** | **Medium** | `.gitignore` ignored `.env.example` and `.env.example` lacked all required env var placeholders | `.gitignore`, `.env.example` | **Fixed** |

---

## 3. Files & Components Created or Modified

### Created
* `src/lib/security-utils.ts` — Timing-safe comparison, rate limiter (Vercel KV + in-memory fallback), HTML escaper, HTML sanitizer, filename sanitizer, and magic-byte validators (PNG/JPEG/WEBP/PDF).
* `src/lib/security.ts` — Server-side `requireAdminSession()` and `assertAdminRole()` authorization helpers + re-exports.
* `tests/security.test.ts` — Automated security regression test suite (`node:test`).

### Modified
* `next.config.ts` — Added `Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, and `images.dangerouslyAllowSVG: false`.
* `src/proxy.ts` — Returned `401`/`403` JSON for `/api/admin`, `/api/client`, and `/api/upload-logo`.
* `src/auth.config.ts` & `src/auth.ts` — Added 7-day JWT `maxAge`, hardened session cookie flags, timing-safe admin env comparison, per-email rate limiting, and failed-login security warnings.
* `src/app/actions/auth.ts` — Added Zod validation, IP rate limiting on login & signup, and safe 10-digit lead matching.
* `src/app/actions/profile.ts` — Enforced 2 MB limit and magic-byte validation on avatar uploads; fixed `CustomerProfile.phone` upsert.
* `src/app/actions/application.ts` — Added Zod validation, magic-byte & size checks on uploaded documents, filename sanitization, and removed raw Prisma error exposure.
* `src/app/actions/admin.ts` — Validated `ApplicationStatus` and `DocumentStatus` enums and added `AuditLog` entries for `deleteLead` and `updateDocumentStatus`.
* `src/app/api/upload-logo/route.ts` — Added `requireAdminSession()`, 2 MB size cap, and PNG magic-byte verification.
* `src/app/api/theme/route.ts` — Added `requireAdminSession()` on `POST`, `secure` cookie flag in production, and sanitized error handling.
* `src/app/api/admin/{branches,forms,forms/upload,lenders,projects,stamp-duty,articles}/route.ts` — Enforced `requireAdminSession()` on mutations, removed `error.message` leaks, restricted mass assignment, and added PDF/image magic-byte + UUID naming on form uploads.
* `src/app/api/track/status/route.ts` — Added IP rate limiting, minimum query length (6 chars), exact-match queries, and PII masking.
* `src/app/api/otp/{send,verify}/route.ts` & `src/lib/otp-store.ts` — Added CSPRNG (`crypto.randomInt`), phone validation, IP & per-phone rate limiting, 3-attempt lockout, timing-safe comparison, and removed production OTP logging.
* `src/app/api/chat/route.ts` — Added IP rate limiting, Zod payload/history bounds, and generic error responses.
* `src/app/api/leads/route.ts` — Added IP rate limiting, Zod schema validation, and CSPRNG reference suffix.
* `src/app/dashboard/page.tsx` & `src/app/dashboard/applications/page.tsx` — Restricted lead phone matching to exact 10-digit `endsWith`.
* `src/lib/email-templates.ts` — Escaped all user-supplied values with `escapeHtml()`.
* `src/app/blog/[slug]/page.tsx` — Sanitized article HTML with `sanitizeHtml()`.
* `.gitignore` & `.env.example` — Preserved `.env.example` in git and documented all required env variables safely.

---

## 4. Tests Executed & Results

| Check | Command | Result |
|---|---|---|
| Security Unit & Regression Tests | `node --test tests/security.test.ts` | **PASS** — 8/8 tests passed (`escapeHtml`, `sanitizeHtml`, `sanitizeFilename`, `isValidImageMagicBytes`, `isValidPdfMagicBytes`, `timingSafeEqualStr`, `checkRateLimit`, `otp-store`) |
| TypeScript Type Check | `npx tsc --noEmit` | **PASS** — Exit code `0` (verified after code edits) |
| Dependency Vulnerability Scan | `npm audit --json` | **12 vulnerabilities** reported (`1` critical in `next`, `4` high in `zod`/`next`/`@auth/core`, `7` moderate) |
| Production Build (`npm run build`) | `npm run build` | **NOT EXECUTED** — Skipped per earlier user permission denial |
| Live HTTP / Penetration Tests | — | **NOT EXECUTED** — No live server started during audit |

---

## 5. Remaining Risks & Manual Actions Required Before Production

1. **Upgrade Vulnerable Dependencies:** Run `npm update next zod` (and evaluate `next-auth` / `nodemailer` updates) in a tested staging environment to remediate `GHSA-2464-fhr4-w9xw` (`next` SVG RCE) and `GHSA-mrhx-c7xc-m3w5` (`zod`).
2. **Configure Distributed Rate Limiting (Vercel KV / Redis):** In-memory rate limiting resets across serverless cold starts. Set `KV_REST_API_URL` and `KV_REST_API_TOKEN` in production.
3. **Move Document Storage to Object Storage:** Currently `application.ts` stores document metadata pointing to `/uploads/...` and `forms/upload` writes to `public/uploads/forms` (ephemeral on serverless platforms). Migrate private borrower documents to Neon Object Storage / S3 with pre-signed, authenticated download URLs.
4. **Rotate Secrets & Enforce Strong `ADMIN_PASSWORD` / `AUTH_SECRET`:** Verify `AUTH_SECRET` is >= 32 random bytes, `ADMIN_PASSWORD` is high-entropy, and all keys (`DATABASE_URL`, `GEMINI_API_KEY`, `FAST2SMS_API_KEY`, `SMTP_PASS`) are rotated if ever shared or exposed.
5. **Verify Neon PostgreSQL Backups & Least-Privilege Roles:** Confirm automated Neon snapshots/PITR retention and ensure the runtime `DATABASE_URL` uses a least-privilege role.
6. **Add CI/CD Security Scanning:** Add GitHub Actions workflows running `npm audit --audit-level=high`, `npx tsc --noEmit`, and `node --test tests/security.test.ts` on every PR.
