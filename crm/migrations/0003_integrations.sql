ALTER TABLE deliveries ADD COLUMN channel TEXT NOT NULL DEFAULT 'email';
ALTER TABLE entries ADD COLUMN receipt TEXT;
CREATE TABLE connection_attempts (connection TEXT NOT NULL, started INTEGER NOT NULL);
CREATE INDEX connection_attempt_window ON connection_attempts(connection, started);
CREATE INDEX connection_attempt_expiry ON connection_attempts(started);
