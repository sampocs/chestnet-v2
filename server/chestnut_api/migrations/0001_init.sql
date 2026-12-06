CREATE TABLE users (id TEXT PRIMARY KEY, apple_sub TEXT NOT NULL UNIQUE, email TEXT, created_at TEXT NOT NULL, last_seq INTEGER NOT NULL DEFAULT 0);
CREATE TABLE sessions (key_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL, revoked_at TEXT);
CREATE TABLE purchases (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, id TEXT NOT NULL, bucket TEXT NOT NULL, name TEXT NOT NULL, amount INTEGER NOT NULL, date TEXT NOT NULL, position INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, change_seq INTEGER NOT NULL, PRIMARY KEY (user_id, id));
CREATE TABLE week_budgets (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, week_start TEXT NOT NULL, budget INTEGER NOT NULL, change_seq INTEGER NOT NULL, PRIMARY KEY (user_id, week_start));
CREATE TABLE settings (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, default_budget INTEGER NOT NULL, change_seq INTEGER NOT NULL);
CREATE INDEX purchases_seq ON purchases (user_id, change_seq);
CREATE INDEX week_budgets_seq ON week_budgets (user_id, change_seq);
CREATE INDEX settings_seq ON settings (user_id, change_seq);
