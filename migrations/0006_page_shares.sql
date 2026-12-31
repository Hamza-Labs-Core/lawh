-- Guest view links for a single page. Only the token's SHA-256 is stored.
CREATE TABLE page_shares (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES pages(id),
  token_sha256 TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL REFERENCES members(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  revoked_at INTEGER
);
CREATE INDEX page_shares_page ON page_shares(page_id, created_at DESC, id DESC) WHERE revoked_at IS NULL;
CREATE INDEX page_shares_expiry ON page_shares(expires_at) WHERE expires_at IS NOT NULL;
