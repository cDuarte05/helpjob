CREATE TABLE messages (id TEXT PRIMARY KEY, seen_at INTEGER NOT NULL);
CREATE TABLE state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE jobs (
 id TEXT PRIMARY KEY,
 title TEXT NOT NULL,
 company TEXT NOT NULL,
 location TEXT NOT NULL,
 model TEXT NOT NULL,
 source TEXT NOT NULL,
 url TEXT NOT NULL UNIQUE,
 reason TEXT NOT NULL,
 keywords TEXT NOT NULL,
 discovered_at INTEGER NOT NULL,
 applied INTEGER NOT NULL DEFAULT 0,
 tracking TEXT NOT NULL DEFAULT '',
 telegram TEXT NOT NULL DEFAULT 'pending',
 notified_at INTEGER
);
CREATE INDEX jobs_recent ON jobs(discovered_at DESC);
CREATE INDEX jobs_telegram ON jobs(telegram, discovered_at);
