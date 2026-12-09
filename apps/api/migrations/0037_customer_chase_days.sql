-- Q53 (session 11): a customer's own "chase the quote after N days". NULL = the usual 7 days.
ALTER TABLE customers
  ADD COLUMN chase_after_days smallint
  CHECK (chase_after_days IS NULL OR chase_after_days BETWEEN 1 AND 90);
