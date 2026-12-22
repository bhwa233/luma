ALTER TABLE api_tokens ADD COLUMN id TEXT;
ALTER TABLE api_tokens ADD COLUMN name TEXT;
ALTER TABLE api_tokens ADD COLUMN suffix TEXT;
ALTER TABLE api_tokens ADD COLUMN sealed TEXT;
ALTER TABLE api_tokens ADD COLUMN expires INTEGER;
ALTER TABLE api_tokens ADD COLUMN revoked INTEGER;
ALTER TABLE api_tokens ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
UPDATE api_tokens SET id=lower(hex(randomblob(16))) WHERE id IS NULL;
CREATE UNIQUE INDEX token_ids ON api_tokens(id);
CREATE INDEX token_use ON ai_activity(client,user_id,started DESC);

CREATE TABLE token_access (
 session_id TEXT PRIMARY KEY REFERENCES session(id) ON DELETE CASCADE,
 until INTEGER NOT NULL
);
CREATE TABLE token_log (
 seq INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id TEXT NOT NULL,
 token_id TEXT NOT NULL,
 action TEXT NOT NULL,
 at INTEGER NOT NULL
);
CREATE TRIGGER token_created AFTER INSERT ON api_tokens BEGIN
 INSERT INTO token_log(user_id,token_id,action,at) VALUES (NEW.user_id,NEW.id,'create',NEW.created);
END;
CREATE TRIGGER token_changed AFTER UPDATE ON api_tokens WHEN NEW.revision>OLD.revision BEGIN
 INSERT INTO token_log(user_id,token_id,action,at) VALUES (NEW.user_id,NEW.id,
 CASE WHEN NEW.revoked IS NOT NULL THEN 'revoke'
 WHEN NEW.hash<>OLD.hash THEN 'rotate'
 WHEN NEW.edit<>OLD.edit OR NEW.scopes<>OLD.scopes THEN 'permissions'
 ELSE 'rename' END,unixepoch()*1000);
END;
CREATE TRIGGER token_removed AFTER DELETE ON api_tokens BEGIN
 INSERT INTO token_log(user_id,token_id,action,at) VALUES (OLD.user_id,OLD.id,'delete',unixepoch()*1000);
END;

CREATE TABLE appearance (
 user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
 accent TEXT NOT NULL,
 mode TEXT NOT NULL,
 revision INTEGER NOT NULL
);
