CREATE TABLE login_challenges (
  id TEXT PRIMARY KEY, email TEXT NOT NULL, proof TEXT NOT NULL,
  expires INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE sessions (id TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE quotas (id TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE forms (
  id TEXT PRIMARY KEY, owner TEXT, config TEXT NOT NULL, version INTEGER NOT NULL
);
CREATE TABLE entries (
  id TEXT PRIMARY KEY, form_id TEXT NOT NULL, submission_key TEXT NOT NULL, fingerprint TEXT NOT NULL, challenge TEXT NOT NULL UNIQUE,
  form_version INTEGER NOT NULL DEFAULT 0, answers TEXT NOT NULL, received INTEGER NOT NULL, reviewed INTEGER NOT NULL DEFAULT 0,
  UNIQUE(form_id, submission_key)
);
CREATE TABLE deliveries (
  id TEXT PRIMARY KEY, entry_id TEXT NOT NULL REFERENCES entries(id), kind TEXT NOT NULL,
  payload TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
  recipient_key TEXT, created INTEGER NOT NULL, due INTEGER NOT NULL, lease TEXT, detail TEXT,
  prepared_body TEXT, composition_note TEXT, provider_id TEXT, accepted INTEGER, UNIQUE(entry_id,kind)
);
CREATE INDEX delivery_queue ON deliveries(state,due);
CREATE INDEX visitor_rate ON deliveries(recipient_key,created);
CREATE INDEX entry_export ON entries(form_id);
