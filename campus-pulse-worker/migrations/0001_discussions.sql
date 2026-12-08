CREATE TABLE legacy_microsoft_profiles (
    subject TEXT PRIMARY KEY,
    user_id TEXT NOT NULL UNIQUE
);

CREATE TABLE discussion_messages (
    id INTEGER PRIMARY KEY,
    event_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    username TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    text TEXT NOT NULL
);

CREATE INDEX discussion_event ON discussion_messages (event_id, id);
CREATE INDEX discussion_user_time ON discussion_messages (user_id, created_at);
