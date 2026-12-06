CREATE TABLE applied_entries (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, entry_id TEXT NOT NULL, PRIMARY KEY (user_id, entry_id));
