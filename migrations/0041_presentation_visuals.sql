ALTER TABLE image_tasks
  ALTER COLUMN project_id DROP NOT NULL,
  ADD COLUMN presentation_id uuid,
  ADD COLUMN presentation_slide_id uuid,
  ADD COLUMN presentation_revision integer,
  ADD COLUMN presentation_applied_revision integer,
  ADD CONSTRAINT image_tasks_presentation
    FOREIGN KEY (workspace_id, presentation_id) REFERENCES presentations(workspace_id, id),
  ADD CONSTRAINT image_tasks_target CHECK (
    (project_id IS NOT NULL AND presentation_id IS NULL AND
     presentation_slide_id IS NULL AND presentation_revision IS NULL AND presentation_applied_revision IS NULL) OR
    (project_id IS NULL AND presentation_id IS NOT NULL AND
     presentation_slide_id IS NOT NULL AND presentation_revision IS NOT NULL AND
     presentation_revision >= 0 AND NOT auto_place AND agent_plan_id IS NULL)
  ),
  ADD CONSTRAINT image_tasks_presentation_request UNIQUE (presentation_id, request_key);
CREATE INDEX image_tasks_presentation_history
  ON image_tasks(presentation_id, created_at DESC, id) WHERE presentation_id IS NOT NULL;
