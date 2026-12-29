CREATE TABLE identity_invites(email TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE identity_devices(
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 challenge TEXT NOT NULL, code TEXT UNIQUE, expires INTEGER NOT NULL,
 access TEXT UNIQUE, access_until INTEGER, refresh TEXT UNIQUE, created INTEGER NOT NULL, used INTEGER
);
CREATE INDEX identity_devices_user ON identity_devices(user_id);
CREATE TABLE identity_used(token TEXT PRIMARY KEY,device TEXT NOT NULL REFERENCES identity_devices(id) ON DELETE CASCADE);
CREATE TABLE identity_events(user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,label TEXT NOT NULL,created INTEGER NOT NULL);
CREATE INDEX identity_events_user ON identity_events(user_id,created);
