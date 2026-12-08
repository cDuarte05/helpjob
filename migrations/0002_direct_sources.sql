ALTER TABLE jobs ADD COLUMN channel TEXT NOT NULL DEFAULT 'gmail';
CREATE INDEX jobs_channel_recent ON jobs(channel, discovered_at DESC, id);

CREATE TABLE direct_checks (
 source_id TEXT PRIMARY KEY,
 checked_at INTEGER NOT NULL,
 status TEXT NOT NULL CHECK (status IN ('ok', 'error')),
 listings INTEGER NOT NULL DEFAULT 0,
 matches INTEGER NOT NULL DEFAULT 0
);
