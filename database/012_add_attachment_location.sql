-- Migration 012: Add attachment location columns to users table
ALTER TABLE users ADD COLUMN IF NOT EXISTS attachment_org_name VARCHAR(255);
ALTER TABLE users ADD COLUMN IF NOT EXISTS attachment_building VARCHAR(255);
ALTER TABLE users ADD COLUMN IF NOT EXISTS attachment_area VARCHAR(255);
ALTER TABLE users ADD COLUMN IF NOT EXISTS attachment_county VARCHAR(100);
ALTER TABLE users ADD COLUMN IF NOT EXISTS attachment_postal VARCHAR(100);
