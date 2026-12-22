ALTER TABLE api_tokens ADD COLUMN scopes TEXT NOT NULL DEFAULT '[]';
CREATE TABLE api_share_receipts (mutation TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, result TEXT NOT NULL);
