-- S1 (session 11): the owner can stop anyone being booked into two places at once.
-- Off by default, which keeps the Q50 behaviour (a double booking is warned about, not blocked).
ALTER TABLE tenants ADD COLUMN stop_double_booking boolean NOT NULL DEFAULT false;
