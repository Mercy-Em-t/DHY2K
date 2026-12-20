-- dollhouse Y2K — Migration 003: Strict Soft-Delete Audit Columns
-- Enforces zero permanent record deletion for users & carts (audit/financial retention).

ALTER TABLE users ADD COLUMN deleted_at TEXT NULL;
ALTER TABLE carts ADD COLUMN deleted_at TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_users_active_email ON users(email) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_carts_active_user ON carts(user_id) WHERE deleted_at IS NULL;
