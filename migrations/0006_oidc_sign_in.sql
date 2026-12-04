-- Optional sign-in with an OpenID Connect provider the copy's operator configures (off unless OIDC_ISSUER is set).
-- A linked sign-in is the provider's issuer and subject, nothing else: an email address never matches anyone.
CREATE TABLE oidc_identities (
  id TEXT PRIMARY KEY, issuer TEXT NOT NULL, subject TEXT NOT NULL, member_id TEXT NOT NULL REFERENCES members(id),
  created_at INTEGER NOT NULL, last_used_at INTEGER,
  -- Where it came from: a link, or a session of the same member. Exactly one when added.
  link_id TEXT REFERENCES access_links(token_sha256) ON DELETE SET NULL,
  session_id TEXT REFERENCES sessions(token_sha256) ON DELETE SET NULL,
  UNIQUE (issuer, subject)
);
CREATE INDEX oidc_identities_member ON oidc_identities(member_id);
CREATE INDEX oidc_identities_link ON oidc_identities(link_id);
CREATE INDEX oidc_identities_session ON oidc_identities(session_id);
-- A sign-in under way at the provider. Single use: taken by one DELETE … RETURNING when the provider sends the
-- browser back, for 10 minutes, and only in the browser that started it (browser_sha256 is its cookie's hash).
-- 'link' adds a sign-in to the session's own member; 'join' uses a setup, invite or reset link.
CREATE TABLE oidc_requests (
  state_sha256 TEXT PRIMARY KEY, browser_sha256 TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('sign_in','link','join')),
  issuer TEXT NOT NULL, verifier TEXT NOT NULL, nonce TEXT NOT NULL,
  member_id TEXT REFERENCES members(id),
  session_id TEXT REFERENCES sessions(token_sha256) ON DELETE CASCADE,
  link_id TEXT REFERENCES access_links(token_sha256) ON DELETE CASCADE,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  CHECK ((purpose = 'sign_in') = (member_id IS NULL)),
  CHECK ((purpose = 'link') = (session_id IS NOT NULL)),
  CHECK ((purpose = 'join') = (link_id IS NOT NULL))
);
CREATE INDEX oidc_requests_expiry ON oidc_requests(expires_at);
CREATE INDEX oidc_requests_member ON oidc_requests(member_id);
CREATE INDEX oidc_requests_session ON oidc_requests(session_id);
CREATE INDEX oidc_requests_link ON oidc_requests(link_id);

-- Sessions get a third source. SQLite can't change a CHECK, so the table is made again. D1 refuses transaction
-- statements and keeps foreign keys on, so dropping the table sets passkeys.session_id to NULL: both are kept
-- in plain tables first and put back. Triggers on other tables name `sessions` and find the new one.
CREATE TABLE sessions_0006 (token_sha256 TEXT, member_id TEXT, label TEXT, created_at INTEGER, last_seen_at INTEGER, expires_at INTEGER, passkey_id TEXT, approval_id TEXT);
INSERT INTO sessions_0006 SELECT token_sha256, member_id, label, created_at, last_seen_at, expires_at, passkey_id, approval_id FROM sessions;
CREATE TABLE passkeys_0006 (credential_id TEXT, session_id TEXT);
INSERT INTO passkeys_0006 SELECT credential_id, session_id FROM passkeys WHERE session_id IS NOT NULL;
DROP TABLE sessions;
CREATE TABLE sessions (
  token_sha256 TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id),
  label TEXT NOT NULL, created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  -- Exactly one source: a passkey, an approval from a signed-in device, or a linked OpenID Connect sign-in.
  passkey_id TEXT REFERENCES passkeys(credential_id) ON DELETE CASCADE,
  approval_id TEXT UNIQUE,
  identity_id TEXT REFERENCES oidc_identities(id) ON DELETE CASCADE,
  CHECK ((passkey_id IS NOT NULL) + (approval_id IS NOT NULL) + (identity_id IS NOT NULL) = 1)
);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE INDEX sessions_member ON sessions(member_id);
CREATE INDEX sessions_passkey ON sessions(passkey_id);
CREATE INDEX sessions_identity ON sessions(identity_id);
INSERT INTO sessions(token_sha256, member_id, label, created_at, last_seen_at, expires_at, passkey_id, approval_id)
  SELECT token_sha256, member_id, label, created_at, last_seen_at, expires_at, passkey_id, approval_id FROM sessions_0006;
UPDATE passkeys SET session_id = (SELECT k.session_id FROM passkeys_0006 k WHERE k.credential_id = passkeys.credential_id)
  WHERE credential_id IN (SELECT credential_id FROM passkeys_0006);
DROP TABLE sessions_0006;
DROP TABLE passkeys_0006;

-- The approver's session must still be live when the approval is used.
CREATE TRIGGER sessions_valid BEFORE INSERT ON sessions
WHEN NOT EXISTS (SELECT 1 FROM members m WHERE m.id = NEW.member_id AND m.joined_at IS NOT NULL AND m.removed_at IS NULL)
  OR (NEW.passkey_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM passkeys k
      WHERE k.credential_id = NEW.passkey_id AND k.member_id = NEW.member_id))
  OR (NEW.approval_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM device_approvals a JOIN sessions s
      ON s.token_sha256 = a.approver_session AND s.member_id = a.member_id AND s.expires_at > unixepoch() * 1000 WHERE a.id = NEW.approval_id
      AND a.member_id = NEW.member_id AND a.used_at IS NULL
      AND a.expires_at > unixepoch() * 1000))
  OR (NEW.identity_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM oidc_identities i
      WHERE i.id = NEW.identity_id AND i.member_id = NEW.member_id))
BEGIN SELECT RAISE(ABORT, 'session not allowed'); END;
CREATE TRIGGER sessions_approval_use AFTER INSERT ON sessions WHEN NEW.approval_id IS NOT NULL
BEGIN UPDATE device_approvals SET used_at = unixepoch() * 1000 WHERE id = NEW.approval_id; END;

-- A link leaves only the new way in: a passkey made from it also removes the member's linked sign-ins.
DROP TRIGGER passkeys_link_use;
CREATE TRIGGER passkeys_link_use AFTER INSERT ON passkeys WHEN NEW.link_id IS NOT NULL
BEGIN
  UPDATE access_links SET used_at = unixepoch() * 1000 WHERE token_sha256 = NEW.link_id;
  UPDATE members SET joined_at = unixepoch() * 1000 WHERE id = NEW.member_id AND joined_at IS NULL;
  INSERT INTO team_members(team_id, member_id, level, set_by, set_at)
    SELECT l.team_id, l.member_id, l.level, l.created_by, unixepoch() * 1000
    FROM access_links l WHERE l.token_sha256 = NEW.link_id AND l.kind = 'invite';
  DELETE FROM sessions WHERE member_id = NEW.member_id;
  DELETE FROM passkeys WHERE member_id = NEW.member_id AND credential_id <> NEW.credential_id;
  DELETE FROM oidc_identities WHERE member_id = NEW.member_id;
  DELETE FROM oidc_requests WHERE member_id = NEW.member_id;
  DELETE FROM auth_challenges WHERE member_id = NEW.member_id;
  DELETE FROM device_approvals WHERE member_id = NEW.member_id;
END;

-- The same rules as a passkey's: from a link that works now (which it then uses, as a passkey would), or from a
-- live session of the same member. The server writes only the INSERT.
CREATE TRIGGER oidc_identities_valid BEFORE INSERT ON oidc_identities
WHEN (NEW.link_id IS NULL) = (NEW.session_id IS NULL)
  OR (NEW.link_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM access_links l JOIN members m ON m.id = l.member_id
      WHERE l.token_sha256 = NEW.link_id AND l.member_id = NEW.member_id AND m.removed_at IS NULL
      AND l.used_at IS NULL AND l.expires_at > unixepoch() * 1000
      AND CASE l.kind WHEN 'owner' THEN m.role = 'owner' WHEN 'invite' THEN m.role = 'member' AND m.joined_at IS NULL
          ELSE m.role = 'member' AND m.joined_at IS NOT NULL END))
  OR (NEW.session_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sessions s
      WHERE s.token_sha256 = NEW.session_id AND s.member_id = NEW.member_id AND s.expires_at > unixepoch() * 1000))
BEGIN SELECT RAISE(ABORT, 'identity not allowed'); END;
CREATE TRIGGER oidc_identities_link_use AFTER INSERT ON oidc_identities WHEN NEW.link_id IS NOT NULL
BEGIN
  UPDATE access_links SET used_at = unixepoch() * 1000 WHERE token_sha256 = NEW.link_id;
  UPDATE members SET joined_at = unixepoch() * 1000 WHERE id = NEW.member_id AND joined_at IS NULL;
  INSERT INTO team_members(team_id, member_id, level, set_by, set_at)
    SELECT l.team_id, l.member_id, l.level, l.created_by, unixepoch() * 1000
    FROM access_links l WHERE l.token_sha256 = NEW.link_id AND l.kind = 'invite';
  DELETE FROM sessions WHERE member_id = NEW.member_id;
  DELETE FROM passkeys WHERE member_id = NEW.member_id;
  DELETE FROM oidc_identities WHERE member_id = NEW.member_id AND id <> NEW.id;
  DELETE FROM oidc_requests WHERE member_id = NEW.member_id;
  DELETE FROM auth_challenges WHERE member_id = NEW.member_id;
  DELETE FROM device_approvals WHERE member_id = NEW.member_id;
END;
-- Only the time of last use changes.
CREATE TRIGGER oidc_identities_fixed BEFORE UPDATE OF id, issuer, subject, member_id, created_at ON oidc_identities
WHEN NEW.id <> OLD.id OR NEW.issuer <> OLD.issuer OR NEW.subject <> OLD.subject OR NEW.member_id <> OLD.member_id
  OR NEW.created_at <> OLD.created_at
BEGIN SELECT RAISE(ABORT, 'identity not allowed'); END;

-- Removing a member also removes their linked sign-ins and sign-ins under way.
DROP TRIGGER members_remove;
CREATE TRIGGER members_remove AFTER UPDATE OF removed_at ON members WHEN NEW.removed_at IS NOT NULL AND OLD.removed_at IS NULL
BEGIN
  DELETE FROM sessions WHERE member_id = NEW.id;
  DELETE FROM passkeys WHERE member_id = NEW.id;
  DELETE FROM oidc_identities WHERE member_id = NEW.id;
  DELETE FROM oidc_requests WHERE member_id = NEW.id;
  DELETE FROM auth_challenges WHERE member_id = NEW.id;
  DELETE FROM device_approvals WHERE member_id = NEW.id;
  DELETE FROM access_links WHERE member_id = NEW.id;
  DELETE FROM access_links WHERE member_id IN (SELECT id FROM members
    WHERE created_by = NEW.id AND joined_at IS NULL AND removed_at IS NULL);
  DELETE FROM auth_challenges WHERE member_id IN (SELECT id FROM members
    WHERE created_by = NEW.id AND joined_at IS NULL AND removed_at IS NULL);
  UPDATE members SET removed_at = NEW.removed_at WHERE created_by = NEW.id AND joined_at IS NULL AND removed_at IS NULL;
  DELETE FROM team_members WHERE member_id = NEW.id;
  UPDATE agent_keys SET revoked_at = NEW.removed_at WHERE revoked_at IS NULL
    AND agent_id IN (SELECT id FROM agents WHERE member_id = NEW.id);
END;
