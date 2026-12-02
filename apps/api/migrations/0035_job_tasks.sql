-- A checklist on each job: things to do or check on site, ticked off by whoever does them.
CREATE TABLE job_tasks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  job_id      uuid NOT NULL,
  position    int NOT NULL,
  body        text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 300),
  created_by  uuid NOT NULL REFERENCES users (id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  done_at     timestamptz,
  done_by     uuid REFERENCES users (id),
  FOREIGN KEY (tenant_id, job_id) REFERENCES jobs (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX job_tasks_job_idx ON job_tasks (tenant_id, job_id, position);

ALTER TABLE job_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_tasks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON job_tasks
  USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
GRANT SELECT, INSERT, UPDATE, DELETE ON job_tasks TO app_user;
