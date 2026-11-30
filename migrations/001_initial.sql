CREATE EXTENSION IF NOT EXISTS postgis;
CREATE TABLE IF NOT EXISTS grievance_state (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    data jsonb NOT NULL
);
