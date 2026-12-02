-- Saved checklists (e.g. "Consumer unit change") to add to a job in one tap. Set by the owner.
ALTER TABLE tenants ADD COLUMN checklist_templates jsonb NOT NULL DEFAULT '[]'::jsonb;
