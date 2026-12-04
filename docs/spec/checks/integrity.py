"""Check the rules schema.sql must enforce by itself. Run: python3 docs/spec/checks/integrity.py"""
import pathlib, re, sqlite3, sys, time

schema = (pathlib.Path(__file__).parent.parent / "schema.sql").read_text()
NOW = int(time.time() * 1000)
DAY = 86_400_000
fails = 0

def fresh():
    db = sqlite3.connect(":memory:", isolation_level=None)
    db.executescript(schema)
    db.execute("PRAGMA foreign_keys=ON")
    db.executescript(f"""
      INSERT INTO projects(id,slug,name_en,name_ar,created_at,archived_at) VALUES('p1','one','One','واحد',1,NULL),('p2','two','Two','اثنان',1,NULL);
      INSERT INTO members(id,name,role,created_at) VALUES('o','Owner','owner',1); UPDATE members SET joined_at=1;
      INSERT INTO agents VALUES('a1','o','bot','x',1,NULL);
      INSERT INTO agent_keys(id,agent_id,secret_hmac,scopes_json,created_at,expires_at) VALUES('k1','a1','h','[]',1,9);
      INSERT INTO pages(id,project_id,slug,title,created_by,created_at,updated_at) VALUES('g1','p1','s','T','a1',1,1);
      INSERT INTO page_versions VALUES('v1','g1',1,'index.html','',1,1,'a1','k1',1);
      INSERT INTO decisions(id,page_id,project_id,key,position,created_at,updated_at) VALUES('d1','g1','p1','k',0,1,1);
      INSERT INTO decision_revisions VALUES('d1',1,'Q','','[]','v1',1,1);
    """)
    return db

def batch(db, *stmts):
    """Like D1 batch(): all or nothing."""
    db.execute("BEGIN")
    try:
        for s in stmts: db.execute(*s) if isinstance(s, tuple) else db.execute(s)
        db.execute("COMMIT"); return True
    except sqlite3.Error:
        db.execute("ROLLBACK"); return False

def check(name, ok):
    global fails
    fails += not ok
    print("ok  " if ok else "FAIL", name)

ANS = "INSERT INTO decision_answers(decision_id,seq,revision,option_id,notes,answered_at,member_id) VALUES('d1',?,?,?,?,5,'o')"
db = fresh()
check("first answer accepted", batch(db, (ANS, (1, 1, 'a', ''))))
check("answer moves the pointer", db.execute("SELECT answer_seq,decided_seq,status FROM decisions").fetchone() == (1, 1, 'answered'))
check("same answer number refused", not batch(db, (ANS, (1, 1, 'b', ''))))
check("skipped answer number refused", not batch(db, (ANS, (3, 1, 'b', ''))))
batch(db, "INSERT INTO decision_revisions VALUES('d1',2,'Q2','','[]','v1',1,1)", "UPDATE decisions SET revision=2,status='stale'")
check("answer for an old revision refused", not batch(db, (ANS, (2, 1, 'b', ''))))
check("refused answers leave no row", db.execute("SELECT count(*) FROM decision_answers").fetchone()[0] == 1)
check("decision still answerable afterwards", batch(db, (ANS, (2, 2, 'b', ''))))
check("empty answer refused", not batch(db, (ANS, (3, 2, None, '  '))))
check("notes-only answer accepted", batch(db, (ANS, (3, 2, None, 'why'))))
db.execute("UPDATE decisions SET status='withdrawn'")
check("withdrawn decision refuses an answer", not batch(db, (ANS, (4, 2, 'a', ''))))
check("answer update refused", not batch(db, "UPDATE decision_answers SET notes='x'"))
check("answer delete refused", not batch(db, "DELETE FROM decision_answers"))
db.execute("UPDATE pages SET deleted_at=?", (NOW - 29 * DAY,))
check("answer delete refused before 30 days", not batch(db, "DELETE FROM decision_answers"))
db.execute("UPDATE pages SET deleted_at=?", (NOW - 31 * DAY,))
C = "INSERT INTO comments(id,page_id,project_id,thread_id,version_n,member_id,author_level,body,created_at) VALUES(?,'g1','p1','c1',1,'o',5,'x',1)"
db.execute("UPDATE pages SET deleted_at=NULL"); db.execute(C, ("c1",)); db.execute(C, ("c2",)); db.execute("UPDATE pages SET deleted_at=?", (NOW - 31 * DAY,))
db.executescript("INSERT INTO blobs VALUES('h','k',1,1,1); INSERT INTO version_files VALUES('v1','a','h','text/plain',1); INSERT INTO page_tags VALUES('g1','t','p1',1); INSERT INTO pages_fts_map(page_id) VALUES('g1'); INSERT INTO pages_fts(rowid,scope,title) VALUES(1,'p1','T')")
check("purge out of order refused", not batch(db, "DELETE FROM decisions", "DELETE FROM pages"))
check("purge of a full page after 30 days, in order", batch(db, "DELETE FROM pages_fts WHERE rowid=1", *[f"DELETE FROM {t}" for t in
      ("pages_fts_map", "page_tags", "comments", "decision_answers", "decision_revisions", "decisions", "version_files", "page_versions", "pages")]))

db = fresh()
db.execute(C, ("c1",)); db.execute(C, ("c2",))
check("removing a thread's first comment removes replies", batch(db, "DELETE FROM comments WHERE id='c1'") and not db.execute("SELECT 1 FROM comments").fetchone())

V = "INSERT INTO page_versions VALUES(?,'g1',?,'i','',1,1,'a1','k1',5)"
db = fresh()
check("publishing moves the page", db.execute("SELECT current_version FROM pages").fetchone()[0] == 1)
check("next version accepted", batch(db, (V, ("v2", 2))))
check("skipped version refused", not batch(db, (V, ("v4", 4))))
db.execute("DELETE FROM decision_revisions"); db.execute("DELETE FROM page_versions WHERE n=2")
check("late publish of a pruned number refused", not batch(db, (V, ("v2b", 2))))
db.execute("UPDATE pages SET deleted_at=1")
check("publish to a deleted page refused", not batch(db, (V, ("v3", 3))))
db = fresh(); db.execute("UPDATE pages SET deleted_at=1")
check("answer on a deleted page refused", not batch(db, (ANS, (1, 1, 'a', ''))))

db = fresh()
OLD, SOON = NOW - DAY, NOW + DAY
# Sign-in. 'm' is a member who joined, 'x' is invited, 'r' is another member.
def people(db):
    db.executescript(f"""
      INSERT INTO members(id,name,created_by,created_at) VALUES('m','Mona','o',1),('r','Rami','o',1),('x','New','o',1);
      UPDATE members SET joined_at=1 WHERE id IN ('m','r');
      INSERT INTO teams VALUES('t1','Design',1),('t2','Ops',1);
      INSERT INTO team_projects VALUES('t1','p1'),('t2','p2');
    """)
def link(tok, kind, member, by, exp=SOON, to=('t1', 2)): return batch(db, ("INSERT INTO access_links(token_sha256,kind,member_id,created_by,created_at,expires_at,team_id,level) VALUES(?,?,?,?,1,?,?,?)", (tok, kind, member, by, exp, *(to if kind == 'invite' else (None, None)))))
def passkey(cred, member, lnk=None, sess=None): return batch(db, ("INSERT INTO passkeys(credential_id,member_id,public_key,sign_count,label,created_at,link_id,session_id) VALUES(?,?,x'00',0,'n',1,?,?)", (cred, member, lnk, sess)))
def session(tok, member, pk=None, approval=None, ident=None): return batch(db, ("INSERT INTO sessions(token_sha256,member_id,label,created_at,last_seen_at,expires_at,passkey_id,approval_id,identity_id) VALUES(?,?,'l',1,1,?,?,?,?)", (tok, member, SOON, pk, approval, ident)))
def identity(i, member, lnk=None, sess=None, sub=None): return batch(db, ("INSERT INTO oidc_identities(id,issuer,subject,member_id,created_at,link_id,session_id) VALUES(?,'https://idp',?,?,1,?,?)", (i, sub or i, member, lnk, sess)))
def idents(m): return [r[0] for r in db.execute("SELECT id FROM oidc_identities WHERE member_id=? ORDER BY 1", (m,))]
def pending(i, exp=SOON): return batch(db, ("INSERT INTO device_approvals(id,code_hmac,secret_sha256,label,created_at,expires_at) VALUES(?,?,'s','l',1,?)", (i, i, exp)))
def approve(i, member, sess): return batch(db, ("UPDATE device_approvals SET approved_at=1,member_id=?,approver_session=? WHERE id=?", (member, sess, i)))
def keys(m): return [r[0] for r in db.execute("SELECT credential_id FROM passkeys WHERE member_id=? ORDER BY 1", (m,))]
def count(t, m): return db.execute(f"SELECT count(*) FROM {t} WHERE member_id=?", (m,)).fetchone()[0]
people(db)
check("a second owner is refused", not batch(db, "UPDATE members SET role='owner' WHERE id='m'"))
check("the owner can't be removed", not batch(db, "UPDATE members SET removed_at=1 WHERE id='o'"))
check("ownership moves in one batch", batch(db, "UPDATE members SET role='member' WHERE id='o'", "UPDATE members SET role='owner' WHERE id='m'")
      and batch(db, "UPDATE members SET role='member' WHERE id='m'", "UPDATE members SET role='owner' WHERE id='o'"))
check("ownership can't move to someone who hasn't joined", not batch(db, "UPDATE members SET role='member' WHERE id='o'", "UPDATE members SET role='owner' WHERE id='x'"))
db = fresh(); people(db)
check("an owner link is refused for a member", not link('bad', 'owner', 'm', None))
check("an invite is refused for someone who joined", not link('bad', 'invite', 'm', 'o'))
check("a reset is refused for someone who hasn't joined", not link('bad', 'reset', 'x', 'o'))
check("a member can't make a reset link", not link('bad', 'reset', 'r', 'm'))
check("a member can't make a link for the owner", not link('bad', 'reset', 'o', 'm'))
check("a member can't re-link someone else's invite", not link('bad', 'invite', 'x', 'm'))
check("setup links work", link('L', 'owner', 'o', None) and link('Lm', 'reset', 'm', 'o') and link('Lx', 'invite', 'x', 'o'))
check("one live link per member", not link('Lx2', 'invite', 'x', 'o'))
check("a passkey needs a source", not passkey('bad', 'o'))
check("an unknown link is refused", not passkey('bad', 'o', 'none'))
check("a link works only for its own member", not passkey('bad', 'o', 'Lx') and not passkey('bad', 'r', 'Lm'))
check("someone who hasn't joined can't have a session", not session('bad', 'x', None, None))
check("the owner joins", passkey('o1', 'o', 'L') and session('so', 'o', 'o1'))
check("an invited person is in no team yet", not count('team_members', 'x'))
check("a link's details can't change", not batch(db, "UPDATE access_links SET level=4 WHERE token_sha256='Lx'") and not batch(db, "UPDATE access_links SET used_at=NULL,expires_at=expires_at+1 WHERE token_sha256='Lx'"))
check("the invited person joins", passkey('x1', 'x', 'Lx') and db.execute("SELECT joined_at FROM members WHERE id='x'").fetchone()[0] > 1)
check("joining adds the team and level of the invite", db.execute("SELECT team_id,level,set_by FROM team_members WHERE member_id='x'").fetchall() == [('t1', 2, 'o')])
check("a used link can't be reopened", not batch(db, "UPDATE access_links SET used_at=NULL WHERE token_sha256='Lx'"))
check("a used link is refused and changes nothing", not passkey('bad', 'x', 'Lx') and keys('x') == ['x1'])
check("a member joins from a reset", passkey('m1', 'm', 'Lm') and session('sm', 'm', 'm1'))
check("a session can't use someone else's passkey", not session('bad', 'o', 'm1'))
check("a session adds a passkey for its own member only", passkey('m2', 'm', None, 'sm') and not passkey('bad', 'o', None, 'sm'))
check("an expired link is refused and changes nothing", batch(db, "DELETE FROM access_links WHERE token_sha256='Lm'") and link('late', 'reset', 'm', 'o', OLD) and not passkey('bad', 'm', 'late') and keys('m') == ['m1', 'm2'])
check("an approval can't be created already given", not batch(db, f"INSERT INTO device_approvals VALUES('bad','b','s','l',1,{SOON},1,NULL,'o','so')"))
check("an approval can't be created already used", not batch(db, f"INSERT INTO device_approvals VALUES('bad','b','s','l',1,{SOON},NULL,1,NULL,NULL)"))
pending('wait'); pending('good'); pending('gone', OLD); pending('old')
check("approving needs a session of that member", not approve('good', 'o', 'sm') and not approve('good', 'o', 'nope'))
check("a device is approved", approve('good', 'm', 'sm') and approve('old', 'm', 'sm'))
check("an expired approval can't be given or revived", not approve('gone', 'm', 'sm') and not batch(db, ("UPDATE device_approvals SET approved_at=1,member_id='m',approver_session='sm',expires_at=? WHERE id='gone'", (SOON,))))
check("an approval can't be extended or used before it is given", not batch(db, "UPDATE device_approvals SET expires_at=expires_at+1 WHERE id='good'") and not batch(db, "UPDATE device_approvals SET used_at=1 WHERE id='wait'"))
check("an approval can't be given twice", not approve('good', 'o', 'so'))
check("an approval not yet given is refused", not session('bad', 'm', None, 'wait'))
pending('short', int(time.time() * 1000) + 300); approve('short', 'm', 'sm'); time.sleep(1.5)
check("an expired approval is refused", count('device_approvals', 'm') == 3 and not session('bad', 'm', None, 'short'))
check("an approval that doesn't exist is refused", not session('bad', 'm', None, 'nope'))
check("an approval signs in only its own member", not session('bad', 'o', None, 'good'))
check("a good approval works once", session('sa', 'm', None, 'good') and not session('bad', 'm', None, 'good'))
db.execute("DELETE FROM sessions WHERE token_sha256='sa'")
check("and not again after that session ends", not batch(db, "UPDATE device_approvals SET used_at=NULL WHERE id='good'") and not session('bad', 'm', None, 'good'))
check("removing a passkey ends its sessions", batch(db, "DELETE FROM passkeys WHERE credential_id='m1'") and count('sessions', 'm') == 0)
check("an approval dies with the session that gave it", not session('bad', 'm', None, 'old'))
db.execute("INSERT INTO auth_challenges VALUES('ch','register','m','c',1)")
session('sp', 'm', 'm2'); pending('dev'); approve('dev', 'm', 'sp'); session('sd', 'm', None, 'dev')
db.execute("UPDATE sessions SET expires_at=1 WHERE token_sha256='sp'")
check("an expired session can't add a passkey or approve a device", not passkey('bad', 'm', None, 'sp') and not approve('wait', 'm', 'sp'))
check("a reset leaves only the new passkey", batch(db, "DELETE FROM access_links WHERE member_id='m' AND used_at IS NULL") and link('Lm2', 'reset', 'm', 'o') and session('sm2', 'm', 'm2') and passkey('m3', 'm', 'Lm2') and keys('m') == ['m3'])
check("a reset ends the member's sessions, approvals and challenges", count('sessions', 'm') + count('device_approvals', 'm') + count('auth_challenges', 'm') == 0)
check("a session that ended can't add a passkey", not passkey('bad', 'm', None, 'sm2'))
check("a session that ended can't approve a device", not approve('wait', 'm', 'sm2'))
check("a reset leaves other people alone", keys('o') == ['o1'] and keys('x') == ['x1'] and count('sessions', 'o') == 1)

# Linked sign-ins (OpenID Connect): the same sources and the same resets as passkeys.
check("a sign-in needs exactly one source", not identity('bad', 'm') and not identity('bad', 'o', 'nope') and not session('bad', 'o', 'o1', None, 'nope'))
check("a session links a sign-in for its own member only", identity('io', 'o', None, 'so') and not identity('bad', 'm', None, 'so'))
check("an issuer's subject belongs to one member", session('sm3', 'm', 'm3') and not identity('bad', 'm', None, 'sm3', 'io'))
check("a linked sign-in starts a session for its member only", session('sio', 'o', None, None, 'io') and not session('bad', 'm', None, None, 'io'))
check("a session has exactly one source", not session('bad', 'o', 'o1', None, 'io'))
check("a linked sign-in can't move to someone else", not batch(db, "UPDATE oidc_identities SET member_id='m' WHERE id='io'") and not batch(db, "UPDATE oidc_identities SET subject='x' WHERE id='io'") and batch(db, "UPDATE oidc_identities SET last_used_at=9 WHERE id='io'"))
check("unlinking a sign-in ends its sessions", batch(db, "DELETE FROM oidc_identities WHERE id='io'") and not db.execute("SELECT 1 FROM sessions WHERE token_sha256='sio'").fetchone())
check("an invite joins with a linked sign-in", link('Ly', 'invite', 'y', 'o') if batch(db, "INSERT INTO members(id,name,created_by,created_at) VALUES('y','Yara','o',1)") else False)
check("which puts them in the team and uses the link", identity('iy', 'y', 'Ly') and db.execute("SELECT joined_at FROM members WHERE id='y'").fetchone()[0] > 1
      and db.execute("SELECT level FROM team_members WHERE member_id='y'").fetchone() == (2,) and not identity('bad', 'y', 'Ly', None, 'other') and session('sy', 'y', None, None, 'iy'))
check("a reset by passkey removes linked sign-ins", identity('im', 'm', None, 'sm3') and link('Lm3', 'reset', 'm', 'o') and passkey('m4', 'm', 'Lm3') and idents('m') == [] and keys('m') == ['m4'])
check("a reset by linked sign-in removes passkeys and other sign-ins", session('sm4', 'm', 'm4') and identity('im2', 'm', None, 'sm4') and link('Lm4', 'reset', 'm', 'o')
      and identity('im3', 'm', 'Lm4') and idents('m') == ['im3'] and keys('m') == [] and count('sessions', 'm') == 0)
check("an expired link adds no sign-in", link('Lold', 'reset', 'r', 'o', OLD) and not identity('bad', 'r', 'Lold'))
check("removing a member removes their linked sign-ins and requests", batch(db,
      "INSERT INTO oidc_requests(state_sha256,browser_sha256,purpose,issuer,verifier,nonce,member_id,link_id,created_at,expires_at) VALUES('st','b','join','https://idp','v','n','r','Lold',1,9)",
      "UPDATE members SET removed_at=5 WHERE id='y'", "UPDATE members SET removed_at=5 WHERE id='r'") and idents('y') == [] and count('oidc_requests', 'r') == 0 and count('sessions', 'y') == 0)

# Teams
db = fresh(); people(db)
def put_in(team, member, level, by): return batch(db, ("INSERT INTO team_members VALUES(?,?,?,?,1)", (team, member, level, by)))
def set_level(team, member, level, by): return batch(db, ("UPDATE team_members SET level=?,set_by=? WHERE team_id=? AND member_id=?", (level, by, team, member)))
def level(m, p): return db.execute("SELECT MAX(level) FROM project_access WHERE member_id=? AND project_id=?", (m, p)).fetchone()[0]
AM = "INSERT INTO decision_answers(decision_id,seq,revision,option_id,notes,answered_at,member_id) VALUES('d1',?,1,'a','',5,?)"
CM = "INSERT INTO comments(id,page_id,project_id,thread_id,version_n,member_id,author_level,body,created_at) VALUES(?,'g1','p1',?,1,?,?,'x',1)"
check("no team, no access", level('m', 'p1') is None and not batch(db, (AM, (1, 'm'))) and not batch(db, (CM, ('q', 'q', 'm', 2))))
check("a member can't add people", not put_in('t1', 'r', 1, 'm'))
check("the owner makes a manager", put_in('t1', 'm', 4, 'o') and level('m', 'p1') == 4)
check("access stops at the team's projects", level('m', 'p2') is None)
check("a manager adds a viewer", put_in('t1', 'r', 1, 'm'))
check("a manager can't make a manager", not set_level('t1', 'r', 4, 'm'))
check("a manager can't add people to another team", not put_in('t2', 'r', 1, 'm'))
check("a manager can't change a manager", set_level('t1', 'r', 4, 'o') and not set_level('t1', 'r', 1, 'm') and set_level('t1', 'r', 1, 'o'))
check("someone can't raise their own level", not set_level('t1', 'r', 3, 'r'))
check("a membership can't be moved to another team", not batch(db, "UPDATE team_members SET team_id='t2',set_by='o' WHERE member_id='r'"))
check("the owner is in no team", not put_in('t1', 'o', 1, 'o'))
check("someone invited can't be put in a team before joining", not put_in('t1', 'x', 1, 'o'))
check("a viewer can't answer or comment", not batch(db, (AM, (1, 'r'))) and not batch(db, (CM, ('q', 'q', 'r', 1))) and not batch(db, (CM, ('q', 'q', 'r', 2))))
check("a commenter comments but can't answer", set_level('t1', 'r', 2, 'm') and batch(db, (CM, ('q', 'q', 'r', 2))) and not batch(db, (AM, (1, 'r'))))
check("a comment can't claim a higher level", not batch(db, (CM, ('q2', 'q', 'r', 3))))
check("a decider answers", set_level('t1', 'r', 3, 'm') and batch(db, (AM, (1, 'r'))))
check("earlier comments keep the level they had", db.execute("SELECT author_level FROM comments WHERE id='q'").fetchone()[0] == 2)
check("the highest level of several teams counts", batch(db, "INSERT INTO team_projects VALUES('t2','p1')") and put_in('t2', 'r', 1, 'o') and level('r', 'p1') == 3)
KEY = "SELECT 1 FROM agent_key_projects kp CROSS JOIN project_access x ON x.member_id=? AND x.project_id=kp.project_id AND x.level=4 WHERE kp.key_id=? AND kp.project_id=?"
check("a comment stays in its page's project", not batch(db, "INSERT INTO pages(id,project_id,slug,title,created_by,created_at,updated_at) VALUES('g2','p2','s','T','a1',1,1)",
      "INSERT INTO comments(id,page_id,project_id,thread_id,version_n,member_id,author_level,body,created_at) VALUES('e','g2','p1','e',1,'r',3,'x',1)"))
check("a decision stays in its page's project", not batch(db, "INSERT INTO decisions(id,page_id,project_id,key,position,created_at,updated_at) VALUES('d9','g1','p2','z',0,1,1)"))
db.execute("INSERT INTO pages(id,project_id,slug,title,created_by,created_at,updated_at) VALUES('g3','p1','s3','T','a1',1,1)")
check("a reply stays on its thread's page", not batch(db, "INSERT INTO comments(id,page_id,project_id,thread_id,version_n,member_id,author_level,body,created_at) VALUES('e','g3','p1','q',1,'r',3,'x',1)")
      and batch(db, "INSERT INTO comments(id,page_id,project_id,thread_id,version_n,member_id,author_level,body,created_at) VALUES('e','g1','p1','q',1,'r',3,'x',1)"))
check("an agent replies but can't start a thread", batch(db, "INSERT INTO comments(id,page_id,project_id,thread_id,version_n,agent_id,body,created_at) VALUES('e2','g1','p1','q',1,'a1','x',1)")
      and not batch(db, "INSERT INTO comments(id,page_id,project_id,thread_id,version_n,agent_id,body,created_at) VALUES('e3','g1','p1','e3',1,'a1','x',1)"))
check("a comment can't be edited, but can be resolved and deleted", not batch(db, "UPDATE comments SET author_level=5 WHERE id='q'") and not batch(db, "UPDATE comments SET body='y' WHERE id='q'") and batch(db, "UPDATE comments SET resolved_at=1 WHERE id='q'") and batch(db, "UPDATE comments SET deleted_at=1 WHERE id='q'"))
check("no reply in a deleted thread", not batch(db, (CM, ('q4', 'q', 'r', 3))))
db.execute("UPDATE pages SET deleted_at=1 WHERE id='g3'")
check("no comment on a deleted page", not batch(db, "INSERT INTO comments(id,page_id,project_id,thread_id,version_n,member_id,author_level,body,created_at) VALUES('e4','g3','p1','e4',1,'r',3,'x',1)"))
check("a manager invites only people they added, to their team, up to decider", batch(db, "INSERT INTO members(id,name,created_by,created_at) VALUES('y','Later','m',1)")
      and not link('bad', 'invite', 'y', 'm', to=('t1', 4)) and not link('bad', 'invite', 'y', 'm', to=('t2', 1)) and not link('bad', 'invite', 'x', 'm') and link('Ly', 'invite', 'y', 'm', to=('t1', 3)))
check("a viewer can't add or invite people", set_level('t1', 'r', 1, 'm') and not batch(db, "INSERT INTO members(id,name,created_by,created_at) VALUES('z','Z','r',1)") and not link('bad', 'invite', 'y', 'r') and set_level('t1', 'r', 3, 'm'))
check("nobody is added already joined, or as a second owner", not batch(db, "INSERT INTO members(id,name,created_by,created_at,joined_at) VALUES('z','Z','o',1,1)") and not batch(db, "INSERT INTO members(id,name,role,created_at) VALUES('z','Z','owner',1)"))
check("an invite stops working when its maker loses the level", set_level('t1', 'm', 3, 'o') and not passkey('y1', 'y', 'Ly') and not count('passkeys', 'y')
      and not batch(db, "DELETE FROM access_links WHERE token_sha256='Ly'", "INSERT INTO access_links(token_sha256,kind,member_id,created_by,created_at,expires_at,team_id,level) VALUES('Ly2','invite','y','m',1,9,'t1',1)") and set_level('t1', 'm', 4, 'o'))
REMOVE = "DELETE FROM team_members WHERE team_id=:t AND member_id=:m AND level<4 AND EXISTS (SELECT 1 FROM team_members b WHERE b.team_id=:t AND b.member_id=:by AND b.level=4)"
def remove(t, m, by): return db.execute(REMOVE, dict(t=t, m=m, by=by)).rowcount
check("a manager removes a member of the team, never a manager", remove('t1', 'm', 'm') == 0 and remove('t1', 'r', 'x') == 0 and remove('t1', 'r', 'm') == 1 and put_in('t1', 'r', 3, 'm'))
for i in range(4): db.execute("INSERT INTO teams VALUES(?,?,1)", (f"c{i}", f"c{i}"))
check("at most 5 teams a person", all(put_in(f"c{i}", 'r', 1, 'o') for i in range(3)) and count('team_members', 'r') == 5 and not put_in('c3', 'r', 1, 'o'))
for i in range(10): db.execute("INSERT INTO projects(id,slug,name_en,name_ar,created_at,archived_at) VALUES(?,?,'N','N',1,NULL)", (f"n{i}", f"n{i}"))
check("at most 10 projects a team", all(batch(db, ("INSERT INTO team_projects VALUES('c3',?)", (f"n{i}",))) for i in range(10)) and not batch(db, "INSERT INTO team_projects VALUES('c3','p1')"))
db.executescript("INSERT INTO agents VALUES('am','m','mbot','x',1,NULL); INSERT INTO agent_keys(id,agent_id,secret_hmac,scopes_json,created_at,expires_at) VALUES('km','am','h','[]',1,9); INSERT INTO agent_key_projects VALUES('km','p1')")
check("a key can't get a project its person doesn't manage", not batch(db, "INSERT INTO agent_key_projects VALUES('km','p2')"))
check("nor change project", not batch(db, "UPDATE agent_key_projects SET project_id='p2' WHERE key_id='km'"))
check("nor have a list when it is for all projects", batch(db, "INSERT INTO agent_keys(id,agent_id,secret_hmac,scopes_json,all_projects,created_at,expires_at) VALUES('kall','a1','h','[]',1,1,9),('klist','a1','h','[]',0,1,9)") and not batch(db, "INSERT INTO agent_key_projects VALUES('kall','p1')") and batch(db, "INSERT INTO agent_key_projects VALUES('klist','p2')"))
put_in('t2', 'm', 3, 'o'); check("nor one where they only decide", not batch(db, "INSERT INTO agent_key_projects VALUES('km','p2')"))
set_level('t2', 'm', 4, 'o'); check("a project can be added once they manage it", batch(db, "INSERT INTO agent_key_projects VALUES('km','p2')")); set_level('t2', 'm', 1, 'o')
def key_ok(p): return db.execute(KEY, ('m', 'km', p)).fetchone() is not None
check("a manager's key works only where they manage", key_ok('p1') and not key_ok('p2'))
check("and stops when they no longer manage", set_level('t1', 'm', 3, 'o') and not key_ok('p1') and set_level('t1', 'm', 4, 'o') and key_ok('p1'))
K = "INSERT INTO agent_keys(id,agent_id,secret_hmac,scopes_json,all_projects,created_at,expires_at) VALUES(?,?,'h','[]',?,1,9)"
check("only the owner's agents get a key for all projects", not batch(db, (K, ('ka', 'am', 1))) and not batch(db, "UPDATE agent_keys SET all_projects=1 WHERE id='km'") and batch(db, (K, ('ka', 'a1', 1))))
check("two people can each have an agent of one name", batch(db, "INSERT INTO agents VALUES('am2','m','bot','x',1,NULL)") and not batch(db, "INSERT INTO agents VALUES('am3','m','bot','x',1,NULL)"))
check("an agent that changes person loses its keys", batch(db, (K, ('kb', 'am2', 0)), "UPDATE agents SET member_id='o',name='bot2' WHERE id='am2'") and db.execute("SELECT revoked_at FROM agent_keys WHERE id='kb'").fetchone()[0])
check("a revoked key stays revoked", not batch(db, "UPDATE agent_keys SET revoked_at=NULL WHERE id='kb'"))
link('Lm', 'reset', 'm', 'o'); passkey('m1', 'm', 'Lm'); session('sm', 'm', 'm1'); pending('dev'); approve('dev', 'm', 'sm')
session('sd', 'm', None, 'dev'); pending('dev2'); approve('dev2', 'm', 'sm'); link('Lm2', 'reset', 'm', 'o')
db.execute("INSERT INTO auth_challenges VALUES('ch','register','m','c',1)")
OWNED = ('team_members', 'passkeys', 'sessions', 'device_approvals', 'auth_challenges', 'access_links')
check("the member has one of everything", all(count(t, 'm') for t in OWNED))
check("removing a member ends everything they had", batch(db, "UPDATE members SET removed_at=5 WHERE id='m'") and level('m', 'p1') is None
      and not any(count(t, 'm') for t in OWNED))
check("it revokes their agents' keys", db.execute("SELECT revoked_at FROM agent_keys WHERE id='km'").fetchone()[0] == 5)
check("it cancels their unused invites", not db.execute("SELECT 1 FROM access_links WHERE token_sha256='Ly'").fetchone() and db.execute("SELECT removed_at FROM members WHERE id='y'").fetchone()[0] == 5)
check("a removed member gets no key", not batch(db, (K, ('kc', 'am', 0))))
check("a removed member can't come back, join a team or get a link", not batch(db, "UPDATE members SET removed_at=NULL WHERE id='m'") and not put_in('t1', 'm', 1, 'o') and not link('bad', 'reset', 'm', 'o') and not session('bad', 'm', 'm1'))
check("answers of a removed member stay", batch(db, "UPDATE members SET removed_at=5,name=NULL WHERE id='r'") and db.execute("SELECT member_id FROM decision_answers").fetchone()[0] == 'r')
check("a name is cleared only after removal", not batch(db, "UPDATE members SET name=NULL WHERE id='o'"))
check("deleting a team removes its access", batch(db, "DELETE FROM teams WHERE id='t1'") and not db.execute("SELECT 1 FROM team_members WHERE team_id='t1'").fetchone())

# Ownership transfer. Agents whose name the new owner already uses get their id added.
MOVE = """UPDATE agents SET member_id='m', name=CASE WHEN EXISTS (SELECT 1 FROM agents b WHERE b.member_id='m' AND b.name=agents.name)
  THEN name || ' ' || id ELSE name END WHERE member_id='o'"""
db = fresh(); people(db); db.execute("INSERT INTO agents VALUES('am','m','bot','x',1,NULL)")
put_in('t1', 'm', 4, 'o'); link('trap', 'reset', 'm', 'o'); link('trap2', 'reset', 'r', 'o'); link('inv', 'invite', 'x', 'o'); link('own', 'owner', 'o', None)
check("ownership moves", batch(db, "UPDATE members SET role='member' WHERE id='o'", "UPDATE members SET role='owner' WHERE id='m'", MOVE))
check("no link made before it works after it", not any(passkey('bad', w, t) for w, t in (('m', 'trap'), ('r', 'trap2'), ('x', 'inv'), ('o', 'own'))) and not db.execute("SELECT 1 FROM access_links").fetchone())
check("the new owner is in no team and the old one has no access", count('team_members', 'm') == 0 and level('o', 'p1') is None and not batch(db, (AM, (1, 'o'))) and batch(db, (AM, (1, 'm'))))
check("an agent whose name is taken is renamed", db.execute("SELECT name FROM agents WHERE member_id='m' ORDER BY id").fetchall() == [('bot a1',), ('bot',)])
check("people invited by the old owner are canceled, so none is left without a link", db.execute("SELECT removed_at FROM members WHERE id='x'").fetchone()[0])
check("the old owner's keys stop", db.execute("SELECT revoked_at FROM agent_keys WHERE id='k1'").fetchone()[0])
check("the old owner can't make links", not link('bad', 'reset', 'r', 'o') and link('ok', 'reset', 'r', 'm'))

# Each rule on its own, and beside rows of other people that must not change
def sql(*stmts): return batch(db, *stmts)
def refused(name, *stmts): check(name, not sql(*stmts))
def rows(t, where="1"): return db.execute(f"SELECT * FROM {t} WHERE {where} ORDER BY 1,2").fetchall()
def crowd():
    global db
    db = fresh(); people(db)
    put_in('t1', 'm', 4, 'o'); put_in('t1', 'r', 1, 'o'); put_in('t2', 'r', 4, 'o')
    link('lo', 'owner', 'o', None); passkey('o1', 'o', 'lo'); session('so', 'o', 'o1')
    for w in 'mr':
        link('l' + w, 'reset', w, 'o'); passkey(w + '1', w, 'l' + w); session('s' + w, w, w + '1')
        pending('a' + w); approve('a' + w, w, 's' + w); link('n' + w, 'reset', w, 'o')
        db.execute("INSERT INTO auth_challenges VALUES(?,'register',?,'c',1)", ('c' + w, w))
        db.execute("INSERT INTO agents VALUES(?,?,'bot','x',1,NULL)", ('a' + w, w)); db.execute(K, ('k' + w, 'a' + w, 0))
    db.execute("INSERT INTO members(id,name,created_by,created_at) VALUES('im','By Mona','m',1),('ir','By Rami','r',1)")
    link('vm', 'invite', 'im', 'o'); link('vr', 'invite', 'ir', 'r', to=('t2', 1)); link('vx', 'invite', 'x', 'o')
TABLES = ('sessions', 'passkeys', 'auth_challenges', 'device_approvals', 'team_members', 'access_links')
def others(): return [rows(t, "member_id<>'m' AND member_id<>'im'") for t in TABLES] + [rows('members', "id NOT IN ('m','im')"), rows('agents', "member_id<>'m'"), rows('agent_keys', "agent_id<>'am'")]
crowd(); before = others(); db.execute("UPDATE agent_keys SET revoked_at=3 WHERE id='km'")
check("removal touches nobody else", sql("UPDATE members SET removed_at=5 WHERE id='m'") and others() == before)
check("removal cancels an invite of theirs the owner renewed", not rows('access_links', "member_id='im'") and rows('members', "id='im' AND removed_at=5"))
check("a key revoked earlier keeps its time", rows('agent_keys', "id='km' AND revoked_at=3"))
check("a removal can be saved again unchanged", sql("UPDATE members SET removed_at=5,name=NULL WHERE id='m'"))
crowd(); before = others()
check("a reset touches nobody else", passkey('m9', 'm', 'nm') and others() == before and [keys('m'), count('sessions', 'm')] == [['m9'], 0])
check("a reset keeps the day they joined", rows('members', "id='m' AND joined_at=1"))
crowd(); n = len(rows('team_members')), len(rows('access_links')), others()
check("saving a role unchanged changes nothing", sql("UPDATE members SET role='member' WHERE id='m'") and n == (len(rows('team_members')), len(rows('access_links')), others()))
crowd(); keep = rows('team_members', "member_id='r'"), rows('access_links', "created_by='r' OR used_at IS NOT NULL")
check("transfer leaves other people's teams, links and used links", sql("UPDATE members SET role='member' WHERE id='o'", "UPDATE members SET role='owner' WHERE id='m'")
      and keep == (rows('team_members', "member_id='r'"), rows('access_links', "created_by='r' OR used_at IS NOT NULL")))
crowd(); sql("UPDATE members SET removed_at=5 WHERE id='r'")
refused("ownership can't move to someone removed", "UPDATE members SET role='member' WHERE id='o'", "UPDATE members SET role='owner' WHERE id='r'")
check("an agent keeps its keys when its details change", sql("UPDATE agents SET member_id='m',name='n2' WHERE id='am'") and rows('agent_keys', "id='km' AND revoked_at IS NULL"))
crowd(); sql("UPDATE agent_keys SET revoked_at=3 WHERE id='kr'", "UPDATE agents SET member_id='o',name='bot3' WHERE id='ar'")
check("moving an agent revokes only its live keys", rows('agent_keys', "id='kr' AND revoked_at=3") and rows('agent_keys', "id='km' AND revoked_at IS NULL"))
for c, v in (("id", "'z'"), ("created_at", "2"), ("expires_at", "99"), ("agent_id", "'ar'"), ("secret_hmac", "'z'"), ("scopes_json", "'[1]'"), ("label", "'z'")): refused(f"a key's {c} can't change", f"UPDATE agent_keys SET {c}={v} WHERE id='km'")
check("a key's last use can change, also after it is revoked", sql("UPDATE agent_keys SET last_used_at=2 WHERE id='kr'") and sql("UPDATE agent_keys SET last_used_at=2 WHERE id='km'"))
sql("INSERT INTO agents VALUES('ax','x','b','x',1,NULL)"); refused("no key for someone who hasn't joined", (K, ('kx', 'ax', 0)))
for c, v in (("token_sha256", "'z'"), ("kind", "'reset',team_id=NULL,level=NULL"), ("member_id", "'im'"), ("created_by", "'r'"), ("team_id", "'t2'")):
    refused(f"a link's {c} can't change", "DELETE FROM access_links WHERE member_id='im'", f"UPDATE access_links SET {c}={v} WHERE token_sha256='vx'")
sql("DELETE FROM access_links WHERE member_id='im'")
refused("only a manager of that team invites to it, even someone they added", ("INSERT INTO members(id,name,created_by,created_at) VALUES('q','Q','r',1)"), "INSERT INTO access_links(token_sha256,kind,member_id,created_by,created_at,expires_at,team_id,level) VALUES('q','invite','q','r',1,9,'t1',1)")
refused("a manager can't invite someone another manager added", "INSERT INTO access_links(token_sha256,kind,member_id,created_by,created_at,expires_at,team_id,level) VALUES('q','invite','im','r',1,9,'t2',1)")
refused("a manager of one team can't set levels in another", "UPDATE team_members SET level=2,set_by='r' WHERE team_id='t1' AND member_id='r'")
refused("a viewer can't add, beside a manager", "INSERT INTO members(id,name,created_by,created_at) VALUES('j','J','o',1)", "UPDATE members SET joined_at=1 WHERE id='j'", "INSERT INTO team_members VALUES('t1','j',1,'r',1)")
refused("a manager adds no manager", "INSERT INTO members(id,name,created_by,created_at) VALUES('j','J','o',1)", "UPDATE members SET joined_at=1 WHERE id='j'", "INSERT INTO team_members VALUES('t1','j',4,'m',1)")
check("a manager adds someone who joined", sql("INSERT INTO members(id,name,created_by,created_at) VALUES('j','J','o',1)", "UPDATE members SET joined_at=1 WHERE id='j'", "INSERT INTO team_members VALUES('t1','j',3,'m',1)"))
refused("a membership can't be given to someone else", "UPDATE team_members SET member_id='x',set_by='o' WHERE team_id='t1' AND member_id='j'")
refused("nobody is added already removed", "INSERT INTO members(id,name,created_by,created_at,removed_at) VALUES('z','Z','o',1,1)")
refused("roles are only owner and member", "UPDATE members SET role='x' WHERE id='m'")
for c in ("id='z'", "code_hmac='z'", "secret_sha256='z'", "approved_at=2", "approver_session='so',member_id='o'", "member_id='o'", "label='z'", "created_at=2", "approver_session='z'"): refused(f"a given approval can't change ({c})", f"UPDATE device_approvals SET {c} WHERE id='ar'")
pending('w'); refused("an approval isn't given and used at once", "UPDATE device_approvals SET approved_at=1,member_id='m',approver_session='sm',used_at=1 WHERE id='w'")
refused("an approval has a member, a time and a session, or none", f"INSERT INTO device_approvals VALUES('b','b','s','l',1,{SOON},NULL,NULL,'m','sm')")
refused("an approval names a session only with a member", f"INSERT INTO device_approvals VALUES('b','b','s','l',1,{SOON},NULL,NULL,NULL,'sm')")
refused("a session has one source", f"INSERT INTO sessions VALUES('b','m','l',1,1,{SOON},'m1','am')")
check("a normal session leaves approvals unused", session('s9', 'm', 'm1') and rows('device_approvals', "id='am' AND used_at IS NULL"))
db.execute("UPDATE sessions SET expires_at=1 WHERE token_sha256='sm'"); refused("an approval dies when its session expires", f"INSERT INTO sessions VALUES('b','m','l',1,1,{SOON},NULL,'am')")
refused("a sign-in challenge names no member", "INSERT INTO auth_challenges VALUES('b','sign_in','m','c',1)")
refused("a register challenge names a member", "INSERT INTO auth_challenges VALUES('b','register',NULL,'c',1)")
refused("challenges have two purposes", "INSERT INTO auth_challenges VALUES('b','other',NULL,'c',1)")
L0 = "INSERT INTO access_links(token_sha256,kind,member_id,created_by,created_at,expires_at,team_id,level) VALUES"
refused("a link can't be created already used", "DELETE FROM access_links", "INSERT INTO access_links(token_sha256,kind,member_id,created_by,created_at,expires_at,used_at) VALUES('b','reset','m','o',1,9,1)")
refused("an owner link has no maker", "DELETE FROM access_links", L0 + "('b','owner','o','o',1,9,NULL,NULL)")
refused("a reset link has a maker", "DELETE FROM access_links", L0 + "('b','reset','m',NULL,1,9,NULL,NULL)")
refused("an invite needs a team", "DELETE FROM access_links", L0 + "('b','invite','x','o',1,9,NULL,NULL)")
refused("an invite needs a level", "DELETE FROM access_links", L0 + "('b','invite','x','o',1,9,'t1',NULL)")
refused("a reset gives no team", "DELETE FROM access_links", L0 + "('b','reset','m','o',1,9,'t1',1)")
refused("a reset for the owner is refused", "DELETE FROM access_links", L0 + "('b','reset','o','o',1,9,NULL,NULL)")
CC = "INSERT INTO comments(id,page_id,project_id,thread_id,version_n,member_id,author_level,agent_id,body,created_at) VALUES"
refused("a comment has one author", CC + "('b','g1','p1','b',1,'o',5,'a1','x',1)")
refused("a person's comment has a level", CC + "('b','g1','p1','b',1,'r',NULL,NULL,'x',1)")
refused("an agent's comment has no level", CC + "('t','g1','p1','t',1,'o',5,NULL,'x',1)", CC + "('b','g1','p1','t',1,NULL,5,'a1','x',1)")
sql(CC + "('t','g1','p1','t',1,'o',5,NULL,'x',1)", CC + "('u','g1','p1','t',1,NULL,NULL,'a1','x',1)")
refused("a reply can't start a thread under a reply", CC + "('b','g1','p1','u',1,'o',5,NULL,'x',1)")
refused("a reply needs its thread to exist", "PRAGMA defer_foreign_keys=ON", CC + "('b','g1','p1','nope',1,'o',5,NULL,'x',1)", CC + "('nope','g1','p1','nope',1,'o',5,NULL,'x',1)")
refused("access in another project doesn't count for a comment", CC + "('b','g1','p1','b',1,'r',4,NULL,'x',1)")
refused("access in another project doesn't count for an answer", (AM, (1, 'r')))
crowd(); check("an old link doesn't work while a newer one is live", not passkey('bad', 'r', 'lr') and keys('r') == ['r1'])
passkey('im1', 'im', 'vm'); kept = rows('access_links', "member_id='im'")
check("removing an inviter keeps people who joined", sql("UPDATE members SET removed_at=5 WHERE id='m'") and rows('members', "id='im' AND removed_at IS NULL") and keys('im') == ['im1'] and kept == rows('access_links', "member_id='im'"))
crowd(); sql("UPDATE members SET removed_at=2 WHERE id='im'")
check("someone with a canceled invite can be removed, and that invite keeps its time", sql("UPDATE members SET removed_at=5 WHERE id='m'") and rows('members', "id='im' AND removed_at=2"))
crowd(); passkey('im1', 'im', 'vm'); link('ri', 'reset', 'im', 'o'); sql("UPDATE members SET removed_at=5 WHERE id='m'")
check("removing an inviter keeps a reset link of someone who joined", rows('access_links', "token_sha256='ri'"))
crowd(); before = [rows(t) for t in TABLES]
check("saving 'not removed' on an active member changes nothing", sql("UPDATE members SET removed_at=NULL WHERE id='m'") and before == [rows(t) for t in TABLES] and keys('m') == ['m1'])
crowd(); sql("INSERT INTO auth_challenges VALUES('ci','register','im','c',1)", "UPDATE members SET removed_at=5 WHERE id='m'")
check("canceled invites leave no challenge", not rows('auth_challenges', "member_id='im'"))
crowd(); check("deleting a team cancels its invites only", sql("DELETE FROM teams WHERE id='t2'") and rows('members', "id='ir' AND removed_at IS NOT NULL") and rows('members', "id IN ('im','x') AND removed_at IS NULL") and len(rows('access_links', "member_id IN ('im','x')")) == 2)
passkey('x1', 'x', 'vx'); check("and nobody who joined", sql("DELETE FROM teams WHERE id='t1'") and rows('members', "id='x' AND removed_at IS NULL") and rows('members', "id='im' AND removed_at IS NOT NULL") and keys('x') == ['x1'])
crowd(); sql("UPDATE members SET role='member' WHERE id='o'", "UPDATE members SET role='owner' WHERE id='m'")
check("transfer keeps other people's invites", rows('members', "id='ir' AND removed_at IS NULL") and rows('access_links', "member_id='ir'") and rows('members', "id IN ('im','x') AND removed_at IS NULL") == [])
crowd(); refused("ownership can't move to someone another person invited", "UPDATE members SET role='member' WHERE id='o'", "UPDATE members SET role='owner' WHERE id='ir'")
crowd(); sql("INSERT INTO members(id,name,created_by,created_at) VALUES('nl','No link','o',1),('gone','Gone','o',1)", "UPDATE members SET removed_at=2 WHERE id='gone'")
check("transfer cancels who the old owner invited or sent a link to, and changes no earlier cancellation", sql("UPDATE members SET role='member' WHERE id='o'", "UPDATE members SET role='owner' WHERE id='r'")
      and [x[0] for x in db.execute("SELECT id FROM members WHERE removed_at>2 ORDER BY id")] == ['im', 'ir', 'nl', 'x'] and rows('members', "id='gone' AND removed_at=2"))
crowd(); passkey('im1', 'im', 'vm'); sql("INSERT INTO auth_challenges VALUES('z1','register','ir','c',1),('z2','register','im','c',1)")
check("a removal leaves the challenges of other invites and of people who joined", sql("UPDATE members SET removed_at=5 WHERE id='m'") and len(rows('auth_challenges', "id IN ('z1','z2')")) == 2)
refused("a project can't be moved between teams", "UPDATE team_projects SET team_id='t1' WHERE team_id='t2'")
db = sqlite3.connect(":memory:", isolation_level=None); db.executescript(schema); db.execute("PRAGMA foreign_keys=ON")
db.executescript("INSERT INTO members(id,name,role,created_at) VALUES('o','Owner','owner',1); INSERT INTO teams VALUES('t1','T',1)")
check("first setup works from empty", link('f', 'owner', 'o', None) and passkey('o1', 'o', 'f') and session('so', 'o', 'o1'))
db.execute("UPDATE members SET joined_at=NULL"); refused("the owner can't be invited", L0 + "('b','invite','o','o',1,9,'t1',1)")
crowd()
# Two pages and two decisions: rules look at their own row only.
db.executescript("""INSERT INTO pages(id,project_id,slug,title,created_by,created_at,updated_at) VALUES('gx','p1','gx','T','a1',1,1),('gy','p2','gy','T','a1',1,1);
  INSERT INTO page_tags VALUES('gx','t','p1',1),('g1','t','p1',1);
  INSERT INTO decisions(id,page_id,project_id,key,position,revision,created_at,updated_at) VALUES('dx','gx','p1','k',0,2,1,1),('dy','gy','p2','k',0,1,1,1);
  INSERT INTO decision_revisions VALUES('dx',1,'Q','','[]',NULL,1,1),('dx',2,'Q','','[]',NULL,1,1),('dy',1,'Q','','[]',NULL,1,1);""")
refused("a version follows its own page's number", "INSERT INTO page_versions VALUES('vb','gx',2,'i','',1,1,'a1','k1',5)")
check("publishing moves only its own page and tags", sql("INSERT INTO page_versions VALUES('vb','gx',1,'i','',1,1,'a1','k1',77)") and rows('pages', "updated_at=77") == rows('pages', "id='gx'") and rows('page_tags', "sort_at=77") == rows('page_tags', "page_id='gx'"))
refused("an answer fits its own decision's revision", "INSERT INTO decision_answers(decision_id,seq,revision,option_id,notes,answered_at,member_id) VALUES('dx',1,1,'a','',5,'o')")
check("an answer moves only its own decision", sql("INSERT INTO decision_answers(decision_id,seq,revision,option_id,notes,answered_at,member_id) VALUES('dx',1,2,'a','',5,'o')") and rows('decisions', "answer_seq=1") == rows('decisions', "id='dx'"))
refused("a manager of another project can't answer, beside a decision they may answer", "INSERT INTO decision_answers(decision_id,seq,revision,option_id,notes,answered_at,member_id) VALUES('dx',2,2,'a','',5,'r')")
check("but answers in their own project", sql("INSERT INTO decision_answers(decision_id,seq,revision,option_id,notes,answered_at,member_id) VALUES('dy',1,1,'a','',5,'r')"))
db.execute("UPDATE pages SET deleted_at=1 WHERE id='gy'")
refused("a page deleted elsewhere doesn't let answers go", "DELETE FROM decision_answers WHERE decision_id='dx'")
refused("a live page elsewhere doesn't allow an answer on a deleted one", "INSERT INTO decision_answers(decision_id,seq,revision,option_id,notes,answered_at,member_id) VALUES('dy',2,1,'a','',5,'o')")

db = fresh()
check("pruning a version keeps its decision wording", batch(db, "DELETE FROM page_versions WHERE id='v1'")
      and db.execute("SELECT version_id,version_n,question FROM decision_revisions").fetchone() == (None, 1, 'Q'))

db = fresh()
db.execute("INSERT INTO uploads VALUES('u1','p1','new','k1',0,'{}',1,2)")
check("unfinished first publish makes no page", db.execute("SELECT count(*) FROM pages WHERE slug='new'").fetchone()[0] == 0)
PAGE = "INSERT INTO pages(id,project_id,slug,title,created_by,created_at,updated_at) VALUES(?,'p1','new','T','a1',1,1)"
check("first of two first publishes wins", batch(db, (PAGE, ('g2',))))
check("second first publish refused", not batch(db, (PAGE, ('g3',))))
check("concurrent version refused", not batch(db, "INSERT INTO page_versions VALUES('v9','g1',1,'i','',1,1,'a1','k1',1)"))

db = fresh()
db.executescript("INSERT INTO blobs VALUES('h','blobs/h/1',1,1,1); INSERT INTO project_blobs VALUES('p1','h'); INSERT INTO uploads VALUES('u1','p1','s','k1',1,'{}',1,2); INSERT INTO upload_blobs VALUES('u1','h')")
check("cleanup refused while an upload pins the blob", not batch(db, "DELETE FROM blobs"))
db.execute("DELETE FROM upload_blobs"); db.execute("INSERT INTO version_files VALUES('v1','a','h','text/plain',1)")
check("cleanup refused while a version uses the blob", not batch(db, "DELETE FROM blobs"))
db.execute("DELETE FROM version_files")
check("cleanup works when unused", batch(db, "DELETE FROM blobs") and not db.execute("SELECT 1 FROM project_blobs").fetchone())

db = fresh()
def tok(kind, value): return kind + value.encode().hex()
def put(rowid, project, status, *tags):
    db.execute("INSERT INTO pages_fts(rowid,scope,title) VALUES(?,?,'storage')", (rowid, " ".join([tok("p", project), tok("s", status), *[tok("t", t) for t in tags]])))
def find(*toks): return [r[0] for r in db.execute("SELECT rowid FROM pages_fts WHERE pages_fts MATCH ? ORDER BY rowid DESC LIMIT 100",
    (" AND ".join([f"scope:{t}" for t in toks] + ["{title summary tags body}:stor*"]),))]
for i in range(150): put(i + 10, "prj_01AAA", "draft")
put(1, "prj_01AAB", "in_review", "api-v2"); put(2, "prj_01AAB", "in_review", "api"); put(3, "prj_01AAB", "draft", "تكلفة سحابية")
check("project filter applies before the limit", find(tok("p", "prj_01AAB")) == [3, 2, 1])
check("status with an underscore matches exactly", find(tok("s", "in_review")) == [2, 1] and find(tok("s", "in")) == [])
check("hyphenated tags don't match each other", find(tok("t", "api")) == [2] and find(tok("t", "api-v2")) == [1])
check("Arabic tags with spaces match", find(tok("t", "تكلفة سحابية")) == [3])
check("a search word can't match the scope column", not db.execute("SELECT 1 FROM pages_fts WHERE pages_fts MATCH ?", ("{title summary tags body}:" + tok("p", "prj_01AAB"),)).fetchone())
def index(page):
    db.execute("DELETE FROM pages_fts_map WHERE page_id=?", (page,)); return db.execute("INSERT INTO pages_fts_map(page_id) VALUES(?)", (page,)).lastrowid
db.execute("INSERT INTO pages(id,project_id,slug,title,created_by,created_at,updated_at) VALUES('g2','p1','z','T','a1',1,1)")
a, b, c = index("g1"), index("g2"), index("g2"); db.execute("DELETE FROM pages_fts_map"); d = index("g1")
check("search rowids only go up, so order is newest first", a < b < c < d)

db = fresh()
db.execute("INSERT INTO page_tags VALUES('g1','t','p1',1)"); db.execute("UPDATE pages SET updated_at=77")
check("tag order follows the page", db.execute("SELECT sort_at FROM page_tags").fetchone()[0] == 77)
check("a comment needs an author", not batch(db, "INSERT INTO comments(id,page_id,project_id,thread_id,version_n,body,created_at) VALUES('c','g1','p1','c',1,'x',1)"))

# Connecting an agent: the answer adds the key
crowd()
def ask(i, exp=SOON): return sql(("INSERT INTO agent_connects(id,code_hmac,secret_hmac,client,machine,created_at,expires_at) VALUES(?,?,?,'claude','laptop',1,?)", (i, 'c' + i, 'h' + i, exp)))
def reply(i, member, sess, agent, everything=0, projects='["p1"]', scopes='[]', exp=99):
    if agent is None: everything = projects = scopes = exp = None
    return ("UPDATE agent_connects SET answered_at=7,member_id=?,approver_session=?,agent_id=?,all_projects=?,projects_json=?,scopes_json=?,key_expires_at=? WHERE id=?", (member, sess, agent, everything, projects, scopes, exp, i))
def key(i): return rows('agent_keys', f"id='{i}'")
def no(name, i, stmt): check(name, not sql(stmt) and not key(i) and rows('agent_connects', f"id='{i}' AND answered_at IS NULL"))
NEW = "INSERT INTO agent_connects(id,code_hmac,secret_hmac,client,machine,created_at,expires_at,answered_at,member_id,approver_session,agent_id) VALUES('q','%s','s','c','m',1,%d,%s)"
for i in 'uvwxyz': check("a request starts", ask(i))
refused("a request can't start already answered", NEW % ('q', SOON, "1,'m','sm',NULL"))
refused("two requests can't have one code", NEW % ('cu', SOON, "NULL,NULL,NULL,NULL"))
check("the same row with another code is fine", sql(NEW % ('q', SOON, "NULL,NULL,NULL,NULL"), "DELETE FROM agent_connects WHERE id='q'"))
for v in ("NULL,'m','sm',NULL", "NULL,NULL,'sm',NULL", "NULL,'m',NULL,NULL"): refused(f"an answer is whole or absent ({v})", NEW % ('q', SOON, v))
sql("INSERT INTO projects(id,slug,name_en,name_ar,created_at,archived_at) VALUES('p3','three','Three','ثلاثة',1,NULL)", "INSERT INTO team_projects VALUES('t1','p3')")
no("a project they don't manage is refused", 'w', reply('w', 'm', 'sm', 'am', projects='["p1","p2"]'))
for k in (dict(projects=None), dict(scopes=None), dict(exp=None), dict(everything=None), dict(everything=2), dict(projects='{"a":"p1"}'), dict(projects='"p1"'), dict(projects='x')): no(f"a whole grant is needed {k}", 'w', reply('w', 'm', 'sm', 'am', **k))
no("the owner's grant has a list or all projects, not both", 'w', reply('w', 'o', 'so', 'a1', 1, '["p1"]'))
no("a key is for all projects or not", 'w', reply('w', 'o', 'so', 'a1', 2, '[]'))
for c in ("scopes_json='[]'", "all_projects=0", "projects_json='[]'", "key_expires_at=9"):
    s_, a_ = reply('w', 'm', 'sm', None); no(f"a refusal grants nothing ({c})", 'w', (re.sub(r"all_projects=\?,.*key_expires_at=\?", c, s_), (*a_[:3], a_[-1])))
check("a new agent is connected in one step", sql("INSERT INTO agents VALUES('new','m','laptop','claude',1,NULL)", reply('u', 'm', 'sm', 'new', projects='["p1","p3"]')))
check("the key is the request's, whole, with its projects", db.execute("SELECT agent_id,secret_hmac,scopes_json,all_projects,created_at,expires_at,label,revoked_at FROM agent_keys WHERE id='u'").fetchone() == ('new', 'hu', '[]', 0, 7, 99, 'laptop', None) and rows('agent_key_projects', "key_id='u'") == [('u', 'p1'), ('u', 'p3')])
refused("an answer is whole or absent (a grant without a person)", f"INSERT INTO agent_connects VALUES('q','q','s','c','m',1,{SOON},NULL,NULL,NULL,'am','[]',0,'[]',9)")
check("an agent can get a second key and keeps the first", sql(reply('v', 'm', 'sm', 'am')) and key('v') and rows('agent_keys', "id='km' AND revoked_at IS NULL"))
check("an answer can't be changed", not sql(reply('u', 'm', 'sm', 'am')) and not sql("UPDATE agent_connects SET client='z' WHERE id='u'"))
no("an answer can't name someone else's agent", 'w', reply('w', 'm', 'sm', 'ar'))
no("an answer needs the person's own session", 'w', reply('w', 'm', 'sr', 'am'))
no("an answer needs a session", 'w', reply('w', 'm', 'nope', 'am'))
no("a member's agent doesn't get all projects", 'w', reply('w', 'm', 'sm', 'am', 1, '[]'))
no("a bad project list adds nothing", 'w', reply('w', 'm', 'sm', 'am', projects='["nope"]'))
for c in ("id='q'", "code_hmac='q'", "secret_hmac='q'", "client='q'", "machine='q'", "created_at=2", "expires_at=expires_at+1"):
    s_, a_ = reply('w', 'm', 'sm', 'am'); no(f"an answer can't change the request ({c})", 'w', (s_.replace(" WHERE", f",{c} WHERE"), a_))
sql("UPDATE agents SET disabled_at=1 WHERE id='am'"); no("a disabled agent isn't connected", 'w', reply('w', 'm', 'sm', 'am')); refused("nor gets a key in Settings", (K, ('dis', 'am', 0))); refused("nor a project on a key it has", "INSERT INTO agent_key_projects VALUES('v','p3')")
sql("UPDATE agents SET disabled_at=NULL WHERE id='am'")
sql("UPDATE agents SET member_id='o',name='moved' WHERE id='am'"); no("an agent that moved away isn't connected", 'w', reply('w', 'm', 'sm', 'am'))
sql("UPDATE agents SET member_id='m',name='bot' WHERE id='am'")
check("a live key can get a project, a revoked one can't", not rows('agent_key_projects', "key_id='v' AND project_id='p3'") and sql("INSERT INTO agents VALUES('lv','m','lv','x',1,NULL)", (K, ('live', 'lv', 0)), "INSERT INTO agent_key_projects VALUES('live','p3')") and sql("UPDATE agent_keys SET revoked_at=3 WHERE id='live'") and not sql("INSERT INTO agent_key_projects VALUES('live','p1')"))
check("and the same answer works when nothing is wrong", sql(reply('w', 'm', 'sm', 'am')) and key('w'))
check("a refused request gives no key and can't be answered again", sql(reply('x', 'm', 'sm', None)) and not key('x') and not sql(reply('x', 'm', 'sm', 'am')))
set_level('t2', 'r', 3, 'o'); no("someone who manages nothing can't connect an agent", 'y', reply('y', 'r', 'sr', 'ar', projects='[]')); refused("nor make a key", (K, ('kv', 'ar', 0))); set_level('t2', 'r', 4, 'o')
sql("UPDATE sessions SET expires_at=1 WHERE token_sha256='sr'"); no("an answer needs a live session", 'y', reply('y', 'r', 'sr', 'ar', projects='["p2"]'))
check("the owner's agent can get all projects", sql(reply('y', 'o', 'so', 'a1', 1, '[]')) and key('y')[0][4] == 1 and not rows('agent_key_projects', "key_id='y'"))
ask('late', 1); no("an expired request can't be answered", 'late', reply('late', 'm', 'sm', 'am'))
CLEAN = f"DELETE FROM agent_connects WHERE expires_at<{NOW}"
check("a request that was cleaned up gives no key", sql(CLEAN) and sql(reply('late', 'm', 'sm', 'am')) and not key('late'))
check("nor a new agent", sql("INSERT INTO agents SELECT 'ghost','m','ghost','x',1,NULL WHERE EXISTS (SELECT 1 FROM agent_connects WHERE id='late' AND answered_at IS NULL)", reply('late', 'm', 'sm', 'ghost')) and not rows('agents', "id='ghost'"))
check("keys stay after their requests are cleaned up", sql("DELETE FROM agent_connects") and key('u') and key('w'))
ask('gone'); check("a person removed meanwhile can't answer", sql("UPDATE members SET removed_at=9 WHERE id='m'") and not sql(reply('gone', 'm', 'sm', 'am')) and not key('gone'))
check("and their connected keys are revoked", rows('agent_keys', "id='u' AND revoked_at=9") and rows('agent_keys', "id='w' AND revoked_at=9"))
crowd(); ask('tr'); sql("UPDATE members SET role='member' WHERE id='o'", "UPDATE members SET role='owner' WHERE id='m'"); no("a former owner can't connect an agent", 'tr', reply('tr', 'o', 'so', 'a1', projects='[]'))
crowd(); ask('rs'); sql("DELETE FROM sessions WHERE token_sha256='sm'"); no("a session ended meanwhile can't answer", 'rs', reply('rs', 'm', 'sm', 'am'))

# Agreement
refused("agreement needs teams", "UPDATE projects SET answers_needed=2 WHERE id='p1'")
sql("INSERT INTO settings VALUES('webhooks','true',1)"); refused("and no other switch", "UPDATE projects SET answers_needed=2 WHERE id='p1'")
refused("also for a new project", "INSERT INTO projects VALUES('pz','z','Z','Z',1,NULL,2)")
def settle(n, level_r=3):
    crowd(); sql("INSERT INTO settings VALUES('teams','true',1)", f"UPDATE projects SET answers_needed={n} WHERE id='p1'"); set_level('t1', 'r', level_r, 'o')
    sql("INSERT INTO members(id,name,created_by,created_at) VALUES('z','Zed','o',1)", "UPDATE members SET joined_at=1 WHERE id='z'"); put_in('t1', 'z', 3, 'o')
VOTE = "INSERT INTO decision_answers(decision_id,seq,revision,option_id,notes,answered_at,member_id,needed,decides) VALUES('d1',?,?,?,'n',?,?,?,?)"
def vote(who, opt, decides, needed=2, rev=1):
    seq = db.execute("SELECT answer_seq+1 FROM decisions WHERE id='d1'").fetchone()[0]
    return sql((VOTE, (seq, rev, opt, 10 + seq, who, needed, decides)))
def state(): return db.execute("SELECT status,answer_seq,decided_seq FROM decisions WHERE id='d1'").fetchone()
def only(name, who, opt, decides, **k):
    check(name, not vote(who, opt, 1 - decides, **k) and vote(who, opt, decides, **k))
settle(2)
check("a project starts with one answer needed", rows('projects', "id='p2' AND answers_needed=1"))
only("the first of two answers doesn't decide", 'm', 'a', 0); check("and the decision stays open", state() == ('open', 1, 0))
only("the same person again doesn't decide", 'm', 'a', 0)
only("another option doesn't decide", 'r', 'b', 0)
only("a second person agreeing decides", 'o', 'a', 1); check("and the answer is the deciding one", state() == ('answered', 4, 4))
settle(2); vote('m', 'a', 0); vote('r', 'a', 1)
only("someone changing their mind alone decides nothing", 'm', 'b', 0); check("and what was decided stays", state() == ('answered', 3, 2))
only("enough people on another option change it", 'z', 'b', 1); check("and that answer is the deciding one", state() == ('answered', 4, 4))
DQ = "INSERT INTO decisions(id,page_id,project_id,key,position,created_at,updated_at) VALUES('dq','g1','p1','q',1,1,1)"; DQ1 = "INSERT INTO decision_revisions VALUES('dq',1,'Q','','[]','v1',1,1)"
settle(2); vote('o', 'a', 0); only("the owner's answer counts as one, also first", 'm', 'a', 1)
settle(3); sql(DQ, DQ1); vote('m', 'a', 0, 3); vote('r', 'a', 0, 3); check("two of three isn't enough", state() == ('open', 2, 0))
only("three of three is", 'z', 'a', 1, needed=3)
settle(2); vote('m', 'a', 0); vote('m', 'b', 0); only("an answer a person replaced doesn't count", 'r', 'a', 0); only("their newest does", 'z', 'b', 1)
settle(2); vote('r', 'a', 0); set_level('t1', 'r', 2, 'o'); only("the answer of someone who may no longer answer doesn't count", 'm', 'a', 0)
set_level('t1', 'r', 3, 'o'); only("and counts again when they may", 'z', 'a', 1)
settle(2); vote('r', 'a', 0); sql("UPDATE members SET removed_at=5 WHERE id='r'"); only("nor that of someone removed", 'm', 'a', 0)
settle(2); vote('r', 'a', 0); db.execute("DELETE FROM team_members WHERE team_id='t1' AND member_id='r'"); only("access in another project doesn't count for agreement", 'm', 'a', 0)
settle(2); vote('o', 'a', 0); sql("UPDATE members SET role='member' WHERE id='o'", "UPDATE members SET role='owner' WHERE id='m'"); only("nor that of a former owner", 'z', 'a', 0); only("the new owner's counts as one", 'm', 'a', 1)
settle(2); vote('m', 'a', 0); sql("INSERT INTO decision_revisions VALUES('d1',2,'Q2','','[]','v1',1,1)", "UPDATE decisions SET revision=2 WHERE id='d1'"); only("an answer to the old wording doesn't count", 'r', 'a', 0, rev=2); only("two to the new one do", 'z', 'a', 1, rev=2)
settle(2); vote('m', 'a', 0); sql("UPDATE decisions SET status='stale' WHERE id='d1'"); vote('m', 'a', 0); check("a question asked again stays so until enough agree", state()[0] == 'stale')
settle(2); check("with two needed, notes alone are refused", not vote('m', None, 0) and not vote('m', None, 1))
check("the number must be the project's", not vote('m', 'a', 1, 1) and not vote('m', 'a', 0, 3) and vote('m', 'a', 0))
sql("UPDATE projects SET answers_needed=1 WHERE id='p1'"); check("changing the number decides nothing by itself", state() == ('open', 1, 0)); only("the next answer does", 'r', 'b', 1, needed=1)
sql("UPDATE projects SET answers_needed=3 WHERE id='p1'"); check("raising it reopens nothing", state()[0] == 'answered')
settle(1); check("with one needed, any answer decides, also notes alone", not vote('m', 'a', 0, 1) and vote('m', 'a', 1, 1) and vote('r', None, 1, 1) and state() == ('answered', 2, 2))
settle(2); sql(DQ, DQ1)
check("an answer to another question doesn't count", sql((VOTE.replace("'d1'", "'dq'"), (1, 1, 'a', 5, 'm', 2, 0)))); only("here", 'r', 'a', 0)
settle(2); sql(DQ, DQ1); vote('m', 'a', 0)
check("newer answers to another question hide nothing here", sql(*[(VOTE.replace("'d1'", "'dq'"), (i, 1, 'b', 5, 'm', 2, 0)) for i in (1, 2, 3)])); only("so two agree", 'r', 'a', 1)
sql("INSERT INTO pages(id,project_id,slug,title,created_by,created_at,updated_at) VALUES('g2','p2','s2','T','a1',1,1)", "INSERT INTO decisions(id,page_id,project_id,key,position,created_at,updated_at) VALUES('dy','g2','p2','k',0,1,1)", "INSERT INTO decision_revisions VALUES('dy',1,'Q','','[]',NULL,1,1)")
check("another project keeps its own number", sql((VOTE.replace("'d1'", "'dy'"), (1, 1, 'a', 5, 'o', 1, 1))))
check("with teams on, a new project can need agreement", sql("INSERT INTO projects VALUES('pz','z','Z','Z',1,NULL,2)"))
for n in (0, 6): refused(f"{n} people can't be asked for", f"UPDATE projects SET answers_needed={n} WHERE id='p1'")
sql("INSERT INTO settings VALUES('webhooks','false',1)", "UPDATE settings SET value_json='true' WHERE key='webhooks'", "UPDATE settings SET value_json='false' WHERE key='webhooks'", "DELETE FROM settings WHERE key='webhooks'", "UPDATE settings SET updated_at=2 WHERE key='teams'")
check("other switches change nothing", rows('projects', "id='p1' AND answers_needed=2"))
check("turning teams off sets every project back to one", sql("UPDATE settings SET value_json='false' WHERE key='teams'") and not rows('projects', "answers_needed>1"))
refused("and it can't be set while off", "UPDATE projects SET answers_needed=2 WHERE id='p1'"); refused("nor for a new project", "INSERT INTO projects VALUES('py','y','Z','Z',1,NULL,2)")
settle(2); check("saving it over again does too", sql("INSERT OR REPLACE INTO settings VALUES('teams','false',1)") and not rows('projects', "answers_needed>1"))
settle(2); check("removing the setting does the same", sql("DELETE FROM settings WHERE key='teams'") and not rows('projects', "answers_needed>1"))
settle(2); check("saving the switch on again changes nothing", sql("INSERT OR REPLACE INTO settings VALUES('teams','true',2)") and rows('projects', "id='p1' AND answers_needed=2"))
check("renaming the setting turns it off", sql("UPDATE settings SET key='other' WHERE key='teams'") and not rows('projects', "answers_needed>1"))
settle(2); sql("INSERT INTO settings VALUES('other','true',1)"); check("another setting's rename changes nothing", sql("UPDATE settings SET key='third' WHERE key='other'") and rows('projects', "answers_needed=2"))
settle(2); sql("INSERT INTO settings VALUES('other','false',1)"); check("nor can another setting replace it", sql("UPDATE OR REPLACE settings SET key='teams' WHERE key='other'") and not rows('projects', "answers_needed>1"))
EV = "INSERT INTO events(project_id,type,subject_id,created_at,actor_type,actor_id) VALUES('p1','t','s',1,"
for v in ("'member','m')", "NULL,'m')", "NULL,NULL)", "'agent',NULL)", "'person',NULL)", "'system','m')"): refused(f"an event says who acted ({v}", EV + v)
check("by a person, an agent or the system", all(sql(EV + v) for v in ("'person','m')", "'agent','am')", "'system',NULL)")))
check("an event says who acted", not sql("INSERT INTO events(project_id,type,subject_id,created_at) VALUES('p1','t','s',1)") and sql("INSERT INTO events(project_id,type,subject_id,created_at,actor_type,actor_id) VALUES('p1','t','s',1,'person','m')"))
sys.exit(1 if fails else 0)
