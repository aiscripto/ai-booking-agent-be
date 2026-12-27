-- Add per-tenant regional and localization settings (nullable JSON; null = server defaults)
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "localization" JSONB;
