# Deployment & Production Guide

## 1. Backend Deployment (`server/`)

1. Provision a MongoDB Atlas cluster (replica set enabled so multi-document financial transactions execute atomically).
2. Provision a Cloudinary account with **Authenticated / Private** delivery enabled and obtain:
   - `CLOUDINARY_CLOUD_NAME`
   - `CLOUDINARY_API_KEY`
   - `CLOUDINARY_API_SECRET`
3. Configure production environment variables (`NODE_ENV=production`, strong 64+ character `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`, restricted `CORS_ORIGINS`, `APP_BASE_URL=https://api.yourdomain.com`).
4. Build and run behind an HTTPS reverse proxy (Nginx / Cloudflare / AWS ALB / Render / Railway):

```bash
npm ci
npm run build
npm start
```

5. Monitor `/health` for readiness/liveness checks.

## 2. Mobile Client Deployment (`client/`)

1. Create `client/.env` or configure EAS Environment Secrets (`EXPO_PUBLIC_APP_ENV=production`, `EXPO_PUBLIC_API_BASE_URL=https://api.yourdomain.com/api/v1`).
2. Never place MongoDB URIs, JWT secrets, or Cloudinary API secrets in mobile `.env`.
3. Build native binaries with EAS:

```bash
npx eas-cli login
npx eas-cli build --platform all --profile production
```
