-- Draft ledger foundation. No reward redemption enabled until checkout/refund integration is certified.
CREATE TABLE IF NOT EXISTS wildones_cycle_rewards (
  user_id text NOT NULL, cycle_id text NOT NULL,
  reward_type text NOT NULL CHECK (reward_type IN ('admission_credit','guest_endorsement')),
  amount_cents integer NOT NULL,
  state text NOT NULL DEFAULT 'available' CHECK (state IN ('available','reserved','redeemed','revoked')),
  earned_at timestamptz NOT NULL DEFAULT now(),
  reservation_id text, redeemed_at timestamptz,
  PRIMARY KEY(user_id,cycle_id,reward_type),
  CHECK ((reward_type='admission_credit' AND amount_cents=2000) OR (reward_type='guest_endorsement' AND amount_cents=0))
);
CREATE UNIQUE INDEX IF NOT EXISTS wildones_cycle_rewards_reservation_unique ON wildones_cycle_rewards(reservation_id) WHERE reservation_id IS NOT NULL;
