CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL,enabled INTEGER DEFAULT 1);
CREATE TABLE administrators(uid TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE passwords(uid TEXT NOT NULL PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,verifier TEXT NOT NULL);
CREATE TABLE keys(id TEXT PRIMARY KEY,uid TEXT REFERENCES users,pub TEXT,counter INTEGER);
CREATE INDEX by_user ON keys(uid);

CREATE TABLE apps(id TEXT PRIMARY KEY,name TEXT,url TEXT UNIQUE,redirect TEXT UNIQUE,digest TEXT,enabled INTEGER DEFAULT 1);
CREATE TABLE app_order(app TEXT PRIMARY KEY REFERENCES apps(id) ON DELETE CASCADE,position INTEGER NOT NULL);
CREATE TABLE grants(uid TEXT REFERENCES users,app TEXT REFERENCES apps,role TEXT,permissions TEXT,PRIMARY KEY(uid,app));

CREATE TABLE masters(hash TEXT PRIMARY KEY,uid TEXT REFERENCES users,exp INTEGER,recent INTEGER,device TEXT UNIQUE);
CREATE INDEX devices ON masters(uid);
CREATE TABLE sessions(hash TEXT PRIMARY KEY,master TEXT REFERENCES masters ON DELETE CASCADE,app TEXT REFERENCES apps,exp INTEGER);
CREATE INDEX children ON sessions(master);
CREATE TABLE codes(hash TEXT PRIMARY KEY,master TEXT REFERENCES masters ON DELETE CASCADE,app TEXT REFERENCES apps,redirect TEXT,challenge TEXT,exp INTEGER);
CREATE INDEX issued ON codes(master);
CREATE TABLE exits(hash TEXT PRIMARY KEY,master TEXT REFERENCES masters ON DELETE CASCADE,app TEXT REFERENCES apps,scope TEXT,exp INTEGER);
CREATE INDEX pending ON exits(master);

CREATE TABLE challenges(hash TEXT PRIMARY KEY,data TEXT,exp INTEGER);
CREATE TABLE invites(hash TEXT PRIMARY KEY,uid TEXT NOT NULL REFERENCES users,exp INTEGER);
CREATE TABLE recovery(hash TEXT PRIMARY KEY,uid TEXT NOT NULL REFERENCES users,generated_at INTEGER NOT NULL CHECK(generated_at>0));
CREATE TABLE audit(id INTEGER PRIMARY KEY,uid TEXT,event TEXT,exp INTEGER);
CREATE TABLE limits(hash TEXT PRIMARY KEY,n INTEGER,exp INTEGER);

CREATE INDEX expire_masters ON masters(exp);
CREATE INDEX expire_sessions ON sessions(exp);
CREATE INDEX expire_codes ON codes(exp);
CREATE INDEX expire_exits ON exits(exp);
CREATE INDEX expire_challenges ON challenges(exp);
CREATE INDEX expire_invites ON invites(exp);
CREATE UNIQUE INDEX recovery_one_per_user ON recovery(uid);
CREATE INDEX expire_audit ON audit(exp);
CREATE INDEX expire_limits ON limits(exp);
