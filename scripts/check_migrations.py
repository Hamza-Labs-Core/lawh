"""The migrations must build exactly docs/spec/schema.sql, with no rows. Run: python3 scripts/check_migrations.py"""
import pathlib, re, sqlite3, sys

root = pathlib.Path(__file__).parent.parent
bad = []

entries = sorted((root / "migrations").iterdir())
for f in entries:
    if not f.is_file() or not re.fullmatch(r"[0-9]{4}_[a-z0-9_]+\.sql", f.name): sys.exit(f"FAIL {f.name} isn't a migration file name")
if [int(f.name[:4]) for f in entries] != list(range(1, len(entries) + 1)) or not entries: sys.exit("FAIL migration numbers have a gap or repeat")

def build(scripts):
    db = sqlite3.connect(":memory:", isolation_level=None)
    db.execute("PRAGMA foreign_keys=ON")
    # D1 refuses transactions in a migration. SQLite's own parser says which statements are some.
    def allow(action, *_):
        if action in (sqlite3.SQLITE_TRANSACTION, sqlite3.SQLITE_SAVEPOINT): bad.append("a transaction statement")
        return sqlite3.SQLITE_OK
    db.set_authorizer(allow)
    for s in scripts: db.executescript(s)
    db.set_authorizer(None)
    return db

def objects(db): return {(t, n): " ".join((sql or "").split()) for t, n, sql in db.execute("SELECT type,name,sql FROM sqlite_master")}

read = lambda f: f.read_text(encoding="utf-8")
want = objects(build([read(root / "docs/spec/schema.sql")]))
db = build([read(f) for f in entries])
have = objects(db)
bad += [f"{t} {n} differs between migrations/ and docs/spec/schema.sql" for t, n in sorted(want.keys() | have.keys()) if want.get((t, n)) != have.get((t, n))]
# A new copy must start empty: above all, with every switch off. Search-index tables hold their own bookkeeping.
bad += [f"{n} has rows" for t, n in have if t == "table" and (n == "pages_fts_map" or not n.startswith(("pages_fts_", "sqlite_"))) and db.execute(f"SELECT 1 FROM {n} LIMIT 1").fetchone()]
bad += ["foreign keys don't hold"] if db.execute("PRAGMA foreign_key_check").fetchone() else []
# 0006 makes `sessions` again: a copy's sessions, and which session added a passkey, must survive it.
older = build([read(f) for f in entries[:5]])
older.executescript("""
  INSERT INTO members(id,name,role,created_at) VALUES('o','O','owner',1);
  INSERT INTO access_links(token_sha256,kind,member_id,created_at,expires_at) VALUES('l','owner','o',1,9e15);
  INSERT INTO passkeys(credential_id,member_id,public_key,sign_count,label,created_at,link_id) VALUES('c','o',x'00',0,'n',1,'l');
  INSERT INTO sessions(token_sha256,member_id,label,created_at,last_seen_at,expires_at,passkey_id) VALUES('s','o','l',1,2,9e15,'c');
  INSERT INTO passkeys(credential_id,member_id,public_key,sign_count,label,created_at,session_id) VALUES('c2','o',x'00',0,'n',1,'s');
  INSERT INTO device_approvals(id,code_hmac,secret_sha256,label,created_at,expires_at) VALUES('d','h','x','l',1,9e15);
  UPDATE device_approvals SET approved_at=1, member_id='o', approver_session='s' WHERE id='d';
  INSERT INTO sessions(token_sha256,member_id,label,created_at,last_seen_at,expires_at,approval_id) VALUES('s2','o','l',1,2,9e15,'d');
""")
for f in entries[5:]: older.executescript(read(f))
if list(older.execute("SELECT token_sha256,passkey_id,approval_id,identity_id FROM sessions ORDER BY 1")) != [('s', 'c', None, None), ('s2', None, 'd', None)] \
    or list(older.execute("SELECT credential_id,session_id FROM passkeys ORDER BY 1")) != [('c', None), ('c2', 's')] \
    or older.execute("PRAGMA foreign_key_check").fetchone(): bad.append("0006 loses sessions or passkeys' sources")
for b in bad: print("FAIL", b)
if not bad: print(f"ok   {len(entries)} migration(s) build the {len(want)} objects of schema.sql, empty")
sys.exit(1 if bad else 0)
