-- Better Auth 1.7.31 plugin schemas. Keep existing user IDs and legacy Pocket grants.
CREATE TABLE "oauthClient" (
  id TEXT PRIMARY KEY NOT NULL,
  "clientId" TEXT NOT NULL UNIQUE,
  "clientSecret" TEXT,
  "clientDiscoveryId" TEXT,
  "disabled" INTEGER,
  "skipConsent" INTEGER,
  "enableEndSession" INTEGER,
  "subjectType" TEXT,
  "scopes" TEXT,
  "clientCredentialsScopes" TEXT,
  "userId" TEXT REFERENCES user(id) ON DELETE CASCADE,
  "createdAt" DATE,
  "updatedAt" DATE,
  "name" TEXT,
  "uri" TEXT,
  "icon" TEXT,
  "contacts" TEXT,
  "tos" TEXT,
  "policy" TEXT,
  "softwareId" TEXT,
  "softwareVersion" TEXT,
  "softwareStatement" TEXT,
  "redirectUris" TEXT NOT NULL,
  "postLogoutRedirectUris" TEXT,
  "backchannelLogoutUri" TEXT,
  "backchannelLogoutSessionRequired" INTEGER,
  "tokenEndpointAuthMethod" TEXT,
  "applicationType" TEXT,
  "jwks" TEXT,
  "jwksUri" TEXT,
  "grantTypes" TEXT,
  "responseTypes" TEXT,
  "requirePKCE" INTEGER,
  "dpopBoundAccessTokens" INTEGER,
  "referenceId" TEXT,
  "metadata" TEXT
);
CREATE INDEX oauthClient_user ON oauthClient(userId);
CREATE TABLE "oauthResource" (
  id TEXT PRIMARY KEY NOT NULL,
  "identifier" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "accessTokenTtl" INTEGER,
  "refreshTokenTtl" INTEGER,
  "signingAlgorithm" TEXT,
  "signingKeyId" TEXT,
  "allowedScopes" TEXT,
  "customClaims" TEXT,
  "dpopBoundAccessTokensRequired" INTEGER,
  "disabled" INTEGER,
  "createdAt" DATE,
  "updatedAt" DATE,
  "policyVersion" INTEGER,
  "metadata" TEXT
);
CREATE TABLE "oauthClientResource" (
  id TEXT PRIMARY KEY NOT NULL,
  "clientId" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "metadata" TEXT,
  "createdAt" DATE
);
CREATE TABLE "oauthRefreshToken" (
  id TEXT PRIMARY KEY NOT NULL,
  "token" TEXT NOT NULL UNIQUE,
  "clientId" TEXT NOT NULL,
  "sessionId" TEXT,
  "userId" TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  "referenceId" TEXT,
  "authorizationCodeId" TEXT,
  "resources" TEXT,
  "requestedUserInfoClaims" TEXT,
  "expiresAt" DATE,
  "createdAt" DATE,
  "revoked" DATE,
  "rotatedAt" DATE,
  "rotationReplayResponse" TEXT,
  "rotationReplayExpiresAt" DATE,
  "authTime" DATE,
  "confirmation" TEXT,
  "scopes" TEXT NOT NULL
);
CREATE INDEX oauthRefreshToken_user ON oauthRefreshToken(userId);
CREATE TABLE "oauthAccessToken" (
  id TEXT PRIMARY KEY NOT NULL,
  "token" TEXT UNIQUE,
  "clientId" TEXT NOT NULL,
  "sessionId" TEXT,
  "userId" TEXT REFERENCES user(id) ON DELETE CASCADE,
  "referenceId" TEXT,
  "authorizationCodeId" TEXT,
  "resources" TEXT,
  "requestedUserInfoClaims" TEXT,
  "refreshId" TEXT,
  "expiresAt" DATE,
  "createdAt" DATE,
  "revoked" DATE,
  "confirmation" TEXT,
  "scopes" TEXT NOT NULL
);
CREATE INDEX oauthAccessToken_user ON oauthAccessToken(userId);
CREATE TABLE "oauthConsent" (
  id TEXT PRIMARY KEY NOT NULL,
  "clientId" TEXT NOT NULL,
  "userId" TEXT REFERENCES user(id) ON DELETE CASCADE,
  "referenceId" TEXT,
  "resources" TEXT,
  "requestedUserInfoClaims" TEXT,
  "scopes" TEXT NOT NULL,
  "createdAt" DATE,
  "updatedAt" DATE
);
CREATE INDEX oauthConsent_user ON oauthConsent(userId);
CREATE TABLE "oauthClientAssertion" (
  id TEXT PRIMARY KEY NOT NULL,
  "expiresAt" DATE NOT NULL
);
CREATE TABLE "passkey" (
  id TEXT PRIMARY KEY NOT NULL,
  "name" TEXT,
  "publicKey" TEXT NOT NULL,
  "userId" TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  "credentialID" TEXT NOT NULL UNIQUE,
  "counter" INTEGER NOT NULL,
  "deviceType" TEXT NOT NULL,
  "backedUp" INTEGER NOT NULL,
  "transports" TEXT,
  "createdAt" DATE,
  "aaguid" TEXT
);
CREATE INDEX passkey_user ON passkey(userId);
CREATE TABLE "jwks" (
  id TEXT PRIMARY KEY NOT NULL,
  "publicKey" TEXT NOT NULL,
  "privateKey" TEXT NOT NULL,
  "createdAt" DATE NOT NULL,
  "expiresAt" DATE,
  "alg" TEXT,
  "crv" TEXT
);
INSERT INTO oauthClient(id,clientId,name,applicationType,tokenEndpointAuthMethod,redirectUris,scopes,grantTypes,responseTypes,requirePKCE,skipConsent,disabled,createdAt,updatedAt)
VALUES ('pocket','pocket','Pocket','native','none','["dev.bhwa.pocket:/callback"]','["openid","email","offline_access","collection"]','["authorization_code","refresh_token"]','["code"]',1,0,0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);

CREATE UNIQUE INDEX account_google_subject ON account(accountId) WHERE providerId='google';
CREATE UNIQUE INDEX account_google_user ON account(userId) WHERE providerId='google';
CREATE TABLE identity_security (
 user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
 disabled INTEGER NOT NULL DEFAULT 0,
 secret TEXT, last_step INTEGER
);
CREATE TABLE identity_proof (
 sid TEXT PRIMARY KEY REFERENCES session(id) ON DELETE CASCADE,
 verified INTEGER NOT NULL DEFAULT 0,
 email_until INTEGER NOT NULL DEFAULT 0,
 setup TEXT, setup_until INTEGER
);
CREATE TABLE identity_recovery (
 user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
 digest TEXT PRIMARY KEY NOT NULL
);
CREATE TRIGGER identity_no_disabled_sessions BEFORE INSERT ON session
WHEN EXISTS (SELECT 1 FROM identity_security WHERE user_id=NEW.userId AND disabled=1)
BEGIN SELECT RAISE(ABORT,'account disabled'); END;
