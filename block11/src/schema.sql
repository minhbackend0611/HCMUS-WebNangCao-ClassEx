CREATE TABLE IF NOT EXISTS accounts (
  id text PRIMARY KEY,
  name text NOT NULL
);
CREATE TABLE IF NOT EXISTS courts (
  id integer PRIMARY KEY,
  name text NOT NULL
);
CREATE TABLE IF NOT EXISTS demo_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  generation integer NOT NULL,
  start_date date NOT NULL
);
CREATE TABLE IF NOT EXISTS bookings (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts,
  court_id integer NOT NULL REFERENCES courts,
  day date NOT NULL,
  hour integer NOT NULL CHECK (hour BETWEEN 6 AND 21),
  status text NOT NULL CHECK (status IN ('confirmed', 'cancelled')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_booking_per_slot
ON bookings (court_id, day, hour) WHERE status = 'confirmed';
INSERT INTO accounts (id, name) VALUES ('minh', 'Minh'), ('lan', 'Lan'), ('khoa', 'Khoa')
ON CONFLICT DO NOTHING;
INSERT INTO courts (id, name) VALUES (1, 'Sân 1'), (2, 'Sân 2'), (3, 'Sân 3')
ON CONFLICT DO NOTHING;
