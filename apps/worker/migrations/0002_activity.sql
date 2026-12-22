ALTER TABLE api_tokens ADD COLUMN edit INTEGER NOT NULL DEFAULT 0;
CREATE TABLE ai_activity (
 seq INTEGER PRIMARY KEY AUTOINCREMENT, started INTEGER NOT NULL, elapsed INTEGER,
 client TEXT NOT NULL, method TEXT NOT NULL, tool TEXT NOT NULL,
 outcome TEXT NOT NULL DEFAULT 'pending', code INTEGER, resource TEXT,
 record_id TEXT, field_id TEXT, mutation_id TEXT, revision INTEGER
);
CREATE INDEX ai_activity_outcome ON ai_activity(outcome,seq);
ALTER TABLE shares ADD COLUMN snapshot TEXT;
