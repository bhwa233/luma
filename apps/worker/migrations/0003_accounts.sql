create table "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null);

create table "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);

create table "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);

create table "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);

create index "session_userId_idx" on "session" ("userId");

create index "account_userId_idx" on "account" ("userId");

create index "verification_identifier_idx" on "verification" ("identifier");

-- One atomic owner claim per personal workspace, even across Worker instances.
CREATE TABLE workspace_members (
 workspace_id TEXT PRIMARY KEY CHECK(workspace_id='personal'),
 user_id TEXT NOT NULL UNIQUE REFERENCES user(id),
 role TEXT NOT NULL CHECK(role='owner')
);
CREATE TABLE auth_upgrade (legacy INTEGER PRIMARY KEY);
INSERT INTO auth_upgrade SELECT 1 WHERE EXISTS(SELECT 1 FROM sessions)
 OR EXISTS(SELECT 1 FROM api_tokens) OR EXISTS(SELECT 1 FROM shares)
 OR EXISTS(SELECT 1 FROM ai_activity);
DROP TABLE sessions;
ALTER TABLE api_tokens ADD COLUMN user_id TEXT REFERENCES user(id);
ALTER TABLE ai_activity ADD COLUMN user_id TEXT;
ALTER TABLE ai_activity ADD COLUMN workspace_id TEXT;

-- Deployment-only provisioning. A single INSERT is atomic, including the
-- trigger. There is no HTTP route to this table. Do not retain the staging row.
CREATE TABLE owner_setup (
 id TEXT PRIMARY KEY, email TEXT NOT NULL, password_hash TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('bind','reset')),
 bind_tokens INTEGER NOT NULL, created TEXT NOT NULL
);
CREATE TRIGGER bind_owner AFTER INSERT ON owner_setup WHEN NEW.action='bind'
BEGIN
 INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt)
 VALUES(NEW.id,'Luma',NEW.email,0,NEW.created,NEW.created);
 INSERT INTO workspace_members VALUES('personal',NEW.id,'owner');
 INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt)
 VALUES(NEW.id,NEW.id,'credential',NEW.id,NEW.password_hash,NEW.created,NEW.created);
 UPDATE api_tokens SET user_id=NEW.id WHERE user_id IS NULL AND NEW.bind_tokens=1;
 DELETE FROM owner_setup WHERE id=NEW.id;
END;
CREATE TRIGGER reset_owner AFTER INSERT ON owner_setup WHEN NEW.action='reset'
BEGIN
 SELECT CASE WHEN NOT EXISTS(
  SELECT 1 FROM user JOIN workspace_members ON user.id=workspace_members.user_id
  WHERE user.email=NEW.email AND role='owner'
 ) THEN RAISE(ABORT,'Owner mismatch') END;
 UPDATE account SET password=NEW.password_hash,updatedAt=NEW.created
 WHERE providerId='credential' AND userId=(SELECT id FROM user WHERE email=NEW.email);
 DELETE FROM session WHERE userId=(SELECT id FROM user WHERE email=NEW.email);
 DELETE FROM owner_setup WHERE id=NEW.id;
END;
