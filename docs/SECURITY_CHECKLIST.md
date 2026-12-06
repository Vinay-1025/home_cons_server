# Production Security Checklist

- [x] **Secrets Isolation**: `.env` excluded in both `client/.gitignore` and `server/.gitignore`; `.env.example` provides placeholders only.
- [x] **No Client Secrets**: Mobile app stores only public API URL configuration; DB credentials, JWT signing secrets, and Cloudinary API secrets remain strictly on the backend.
- [x] **Startup Env Validation**: Zod validates required environment variables at startup and fails fast in production if Cloudinary or JWT secrets are missing.
- [x] **Token Security**: Short-lived JWT access tokens + rotating hashed refresh tokens with reuse detection; mobile client stores tokens in `expo-secure-store` (native Keychain/EncryptedSharedPreferences).
- [x] **Project-Level Authorization**: Every project resource route enforces `requireProjectAccess()` verifying project ownership or explicit membership role; cross-user access returns `403`.
- [x] **Private Media & Documents**: Cloudinary assets are uploaded with `type: 'authenticated'` and accessed strictly through time-limited signed URLs (`STORAGE_SIGNED_URL_EXPIRY_SECONDS`).
- [x] **Input Validation & Sanitization**: All request bodies validated via Zod schemas; filenames sanitized; MIME types and 20 MB upload limits enforced.
- [x] **HTTP Hardening**: `helmet`, `cors` origin allowlist, `express-rate-limit`, and Pino log redaction for tokens, passwords, and secrets.
- [x] **Financial Ledger Integrity**: MongoDB transactions wrap purchase/payment mutations; payments against purchases never create duplicate expenses; overpayments are blocked by default; wage overrides and section reopens record immutable audit trails.
- [ ] **TLS / HTTPS**: Terminate TLS 1.2+ at your production load balancer / reverse proxy and set `CORS_ORIGINS` strictly to your production domains.
