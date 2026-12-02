CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(50) NOT NULL,
    email VARCHAR(254) NOT NULL,
    password_hash TEXT NOT NULL,
    role VARCHAR(16) NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'ADMIN')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));

CREATE TABLE IF NOT EXISTS tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    external_id VARCHAR(128) NOT NULL UNIQUE,
    subject VARCHAR(150) NOT NULL,
    body VARCHAR(2000) NOT NULL,
    auto_category VARCHAR(32) NOT NULL CHECK (auto_category IN ('BILLING', 'BUG', 'FEATURE_REQUEST', 'LOGIN', 'DELIVERY')),
    category VARCHAR(32) NOT NULL CHECK (category IN ('BILLING', 'BUG', 'FEATURE_REQUEST', 'LOGIN', 'DELIVERY')),
    is_human_override BOOLEAN NOT NULL DEFAULT FALSE,
    priority VARCHAR(16) NOT NULL CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
    status VARCHAR(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')),
    assignee_id UUID REFERENCES users(id) ON DELETE SET NULL,
    is_reviewed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tickets_filter_created
    ON tickets (status, category, priority, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tickets_created_desc
    ON tickets (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tickets_subject_body_trgm
    ON tickets USING gin (subject gin_trgm_ops, body gin_trgm_ops);

CREATE TABLE IF NOT EXISTS ticket_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    field VARCHAR(32) NOT NULL CHECK (field IN ('category', 'priority', 'status', 'assigneeId')),
    old_value TEXT,
    new_value TEXT,
    actor VARCHAR(254) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ticket_events_ticket_created
    ON ticket_events (ticket_id, created_at DESC);

CREATE TABLE IF NOT EXISTS resources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(60) NOT NULL,
    type VARCHAR(16) NOT NULL CHECK (type IN ('ROOM', 'LAB', 'EQUIPMENT')),
    capacity INT NOT NULL CHECK (capacity >= 1 AND capacity <= 500),
    description VARCHAR(300),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_resources_name_lower ON resources (LOWER(name));
CREATE INDEX IF NOT EXISTS idx_resources_active_type_cap ON resources (is_active, type, capacity, name);

CREATE TABLE IF NOT EXISTS bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    resource_id UUID NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ticket_id UUID REFERENCES tickets(id) ON DELETE SET NULL,
    start_time TIMESTAMPTZ NOT NULL,
    end_time TIMESTAMPTZ NOT NULL,
    purpose VARCHAR(200) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
    decision_note VARCHAR(200),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_booking_time_valid CHECK (
        end_time > start_time AND
        EXTRACT(EPOCH FROM (end_time - start_time)) >= 1800 AND
        EXTRACT(EPOCH FROM (end_time - start_time)) <= 14400
    ),
    CONSTRAINT excl_booking_slot_overlap EXCLUDE USING gist (
        resource_id WITH =,
        tstzrange(start_time, end_time, '[)') WITH &&
    ) WHERE (status IN ('PENDING', 'APPROVED'))
);

CREATE INDEX IF NOT EXISTS idx_bookings_user_status_start ON bookings (user_id, status, start_time);
CREATE INDEX IF NOT EXISTS idx_bookings_resource_status_time ON bookings (resource_id, status, start_time, end_time);
CREATE INDEX IF NOT EXISTS idx_bookings_created_desc ON bookings (created_at DESC);
