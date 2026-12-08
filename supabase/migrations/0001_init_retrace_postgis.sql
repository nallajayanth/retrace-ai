-- RETRACE AI: Global Lost & Found Schema (Supabase PostgreSQL + PostGIS)
-- Safe, additive migration: uses IF NOT EXISTS throughout and preserves existing data.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS postgis;

-- 1. Users (optional lightweight identity / reporter reference)
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alias text NOT NULL,
  email text,
  role text NOT NULL DEFAULT 'member',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Lost Items (public-safe geographic & visual metadata; private vault separated)
CREATE TABLE IF NOT EXISTS lost_items (
  id text PRIMARY KEY,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  reporter_alias text NOT NULL,
  status text NOT NULL CHECK (status IN ('OPEN', 'MATCHED', 'CLAIM_ACTIVE', 'RECOVERED')),
  title text NOT NULL,
  category text NOT NULL,
  description text NOT NULL,
  location_detail text NOT NULL DEFAULT '',
  location_point geography(Point, 4326) NOT NULL,
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  formatted_address text NOT NULL,
  city text NOT NULL DEFAULT '',
  country text NOT NULL DEFAULT '',
  place_id text,
  occurred_at timestamptz NOT NULL,
  media_id text,
  has_image boolean NOT NULL DEFAULT false,
  is_demo_seed boolean NOT NULL DEFAULT false,
  is_demo_session boolean NOT NULL DEFAULT false,
  visual_fingerprint jsonb NOT NULL,
  embedding_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Found Items (public-safe geographic & visual metadata; private vault separated)
CREATE TABLE IF NOT EXISTS found_items (
  id text PRIMARY KEY,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  reporter_alias text NOT NULL,
  status text NOT NULL CHECK (status IN ('OPEN', 'MATCHED', 'CLAIM_ACTIVE', 'RECOVERED')),
  title text NOT NULL,
  category text NOT NULL,
  description text NOT NULL,
  location_detail text NOT NULL DEFAULT '',
  location_point geography(Point, 4326) NOT NULL,
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  formatted_address text NOT NULL,
  city text NOT NULL DEFAULT '',
  country text NOT NULL DEFAULT '',
  place_id text,
  occurred_at timestamptz NOT NULL,
  media_id text,
  has_image boolean NOT NULL DEFAULT false,
  is_demo_seed boolean NOT NULL DEFAULT false,
  is_demo_session boolean NOT NULL DEFAULT false,
  visual_fingerprint jsonb NOT NULL,
  embedding_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Blind-Vault Secrets (service_role only; never exposed to public clients)
CREATE TABLE IF NOT EXISTS item_vaults (
  item_id text PRIMARY KEY,
  item_type text NOT NULL CHECK (item_type IN ('LOST', 'FOUND')),
  finder_private_notes text NOT NULL DEFAULT '',
  concealed_traits jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Item Images (metadata linking EXIF-stripped public copy & private original)
CREATE TABLE IF NOT EXISTS item_images (
  id text PRIMARY KEY,
  item_id text,
  item_type text,
  public_bucket text NOT NULL DEFAULT 'retrace-public-items',
  public_path text NOT NULL,
  public_url text NOT NULL,
  private_bucket text NOT NULL DEFAULT 'retrace-private-originals',
  private_path text NOT NULL,
  mime_type text NOT NULL,
  byte_size integer NOT NULL,
  exif_stripped boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Candidate Matches (enforces uniqueness per lost/found pair)
CREATE TABLE IF NOT EXISTS matches (
  id text PRIMARY KEY,
  lost_item_id text NOT NULL REFERENCES lost_items(id) ON DELETE CASCADE,
  found_item_id text NOT NULL REFERENCES found_items(id) ON DELETE CASCADE,
  overall_score double precision NOT NULL,
  evidence_completeness double precision NOT NULL,
  confidence_tier text NOT NULL CHECK (confidence_tier IN ('HIGH_EVIDENCE', 'MODERATE_EVIDENCE', 'INSUFFICIENT_EVIDENCE')),
  modality_breakdown jsonb NOT NULL,
  supporting_evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  conflicting_evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  missing_signals jsonb NOT NULL DEFAULT '[]'::jsonb,
  distance_km double precision,
  status text NOT NULL CHECK (status IN ('CANDIDATE', 'DISMISSED', 'CLAIM_ACTIVE', 'PENDING_FINDER_REVIEW', 'VERIFIED', 'RECOVERED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_matches_lost_found UNIQUE (lost_item_id, found_item_id)
);

-- 7. Ownership Verification Claims
CREATE TABLE IF NOT EXISTS claims (
  id text PRIMARY KEY,
  match_id text NOT NULL UNIQUE REFERENCES matches(id) ON DELETE CASCADE,
  claimant_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  claimant_alias text NOT NULL,
  attempt_count integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  expected_rubric_hints jsonb NOT NULL DEFAULT '[]'::jsonb,
  responses jsonb NOT NULL DEFAULT '[]'::jsonb,
  per_question_scores jsonb NOT NULL DEFAULT '[]'::jsonb,
  verdict text NOT NULL CHECK (verdict IN ('PENDING', 'AUTO_VERIFIED', 'PENDING_FINDER_REVIEW', 'REJECTED', 'RECOVERED')),
  verdict_score double precision,
  verdict_rationale text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 8. Audit Trail of Verification Attempts
CREATE TABLE IF NOT EXISTS verification_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id text NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  attempt_number integer NOT NULL,
  responses jsonb NOT NULL DEFAULT '[]'::jsonb,
  per_question_scores jsonb NOT NULL DEFAULT '[]'::jsonb,
  verdict text NOT NULL,
  verdict_score double precision NOT NULL,
  rationale text NOT NULL,
  injection_detected boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 9. Handover & PIN Isolation Table (strictly isolated from public item/match views)
CREATE TABLE IF NOT EXISTS recovery_records (
  claim_id text PRIMARY KEY REFERENCES claims(id) ON DELETE CASCADE,
  match_id text NOT NULL UNIQUE REFERENCES matches(id) ON DELETE CASCADE,
  handover_pin text NOT NULL,
  handover_location text NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz
);

-- 10. Multi-Agent Investigation Traceability Logs
CREATE TABLE IF NOT EXISTS agent_runs (
  id text PRIMARY KEY,
  correlation_id text NOT NULL,
  item_id text,
  match_id text,
  agent_name text NOT NULL,
  decision text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('AI', 'DETERMINISTIC', 'FALLBACK')),
  model_used text,
  latency_ms integer NOT NULL,
  summary text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 11. In-App & Outbound Notifications (never stores handover PINs)
CREATE TABLE IF NOT EXISTS notifications (
  id text PRIMARY KEY,
  recipient_role text NOT NULL CHECK (recipient_role IN ('OWNER', 'FINDER')),
  item_id text NOT NULL,
  match_id text,
  title text NOT NULL,
  body text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('IN_APP', 'SIMULATED_EMAIL')),
  read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Spatial GIST & Query Indexes
CREATE INDEX IF NOT EXISTS idx_lost_items_location_point ON lost_items USING GIST (location_point);
CREATE INDEX IF NOT EXISTS idx_found_items_location_point ON found_items USING GIST (location_point);
CREATE INDEX IF NOT EXISTS idx_lost_items_created_at ON lost_items (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_found_items_created_at ON found_items (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_matches_score ON matches (overall_score DESC);
CREATE INDEX IF NOT EXISTS idx_agent_runs_created_at ON agent_runs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications (created_at DESC);

-- PostGIS Nearby Radius Search RPC (ST_DWithin on geography(Point, 4326) in meters)
CREATE OR REPLACE FUNCTION search_nearby_items(
  target_lat double precision,
  target_lng double precision,
  radius_km double precision DEFAULT 50,
  target_type text DEFAULT NULL,
  target_category text DEFAULT NULL,
  max_results integer DEFAULT 60
)
RETURNS TABLE (
  id text,
  item_type text,
  status text,
  title text,
  category text,
  description text,
  location_detail text,
  latitude double precision,
  longitude double precision,
  formatted_address text,
  city text,
  country text,
  place_id text,
  occurred_at timestamptz,
  created_at timestamptz,
  reporter_alias text,
  media_id text,
  has_image boolean,
  is_demo_seed boolean,
  is_demo_session boolean,
  visual_fingerprint jsonb,
  distance_km double precision
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  WITH origin AS (
    SELECT ST_SetSRID(ST_MakePoint(target_lng, target_lat), 4326)::geography AS pt
  ),
  combined AS (
    SELECT
      l.id,
      'LOST'::text AS item_type,
      l.status,
      l.title,
      l.category,
      l.description,
      l.location_detail,
      l.latitude,
      l.longitude,
      l.formatted_address,
      l.city,
      l.country,
      l.place_id,
      l.occurred_at,
      l.created_at,
      l.reporter_alias,
      l.media_id,
      l.has_image,
      l.is_demo_seed,
      l.is_demo_session,
      l.visual_fingerprint,
      ST_Distance(l.location_point, o.pt) / 1000.0 AS distance_km
    FROM lost_items l
    CROSS JOIN origin o
    WHERE (target_type IS NULL OR target_type = 'LOST')
      AND (target_category IS NULL OR l.category = target_category)
      AND ST_DWithin(l.location_point, o.pt, GREATEST(radius_km, 0.1) * 1000.0)

    UNION ALL

    SELECT
      f.id,
      'FOUND'::text AS item_type,
      f.status,
      f.title,
      f.category,
      f.description,
      f.location_detail,
      f.latitude,
      f.longitude,
      f.formatted_address,
      f.city,
      f.country,
      f.place_id,
      f.occurred_at,
      f.created_at,
      f.reporter_alias,
      f.media_id,
      f.has_image,
      f.is_demo_seed,
      f.is_demo_session,
      f.visual_fingerprint,
      ST_Distance(f.location_point, o.pt) / 1000.0 AS distance_km
    FROM found_items f
    CROSS JOIN origin o
    WHERE (target_type IS NULL OR target_type = 'FOUND')
      AND (target_category IS NULL OR f.category = target_category)
      AND ST_DWithin(f.location_point, o.pt, GREATEST(radius_km, 0.1) * 1000.0)
  )
  SELECT *
  FROM combined
  ORDER BY distance_km ASC, created_at DESC
  LIMIT GREATEST(1, LEAST(max_results, 200));
$$;

-- Row-Level Security (RLS) Policies
-- Public clients cannot access private vault traits, rubric hints, handover PINs, or private image paths.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE lost_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE found_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_vaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE verification_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE recovery_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'lost_items' AND policyname = 'Public read lost items'
  ) THEN
    CREATE POLICY "Public read lost items" ON lost_items FOR SELECT TO anon, authenticated USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'found_items' AND policyname = 'Public read found items'
  ) THEN
    CREATE POLICY "Public read found items" ON found_items FOR SELECT TO anon, authenticated USING (true);
  END IF;
END $$;
