ALTER TABLE wildones_cycle_rewards ADD COLUMN IF NOT EXISTS event_id text;
ALTER TABLE wildones_cycle_rewards ADD COLUMN IF NOT EXISTS invitation_id text;
ALTER TABLE wildones_cycle_rewards ADD COLUMN IF NOT EXISTS stripe_session_id text;
CREATE UNIQUE INDEX IF NOT EXISTS wildones_reward_stripe_session_unique ON wildones_cycle_rewards(stripe_session_id) WHERE stripe_session_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS wildones_cycle_reward_audit (
 audit_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id text NOT NULL, cycle_id text NOT NULL, reward_type text NOT NULL,
 transition text NOT NULL, reservation_id text, stripe_session_id text,
 event_id text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS wildones_guest_endorsements (
 endorsement_id text PRIMARY KEY,
 sponsor_id text NOT NULL, cycle_id text NOT NULL, guest_email text NOT NULL,
 event_id text NOT NULL, state text NOT NULL CHECK(state IN ('issued','claimed','revoked')),
 expires_at timestamptz NOT NULL, guest_user_id text, claimed_at timestamptz, consent_version text, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(sponsor_id,cycle_id), UNIQUE(event_id,guest_email)
);
