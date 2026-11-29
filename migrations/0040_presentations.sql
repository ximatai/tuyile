CREATE TABLE presentations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  document jsonb NOT NULL DEFAULT '{"schemaVersion":1,"materials":[],"slides":[]}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(workspace_id, id)
);
CREATE INDEX presentations_workspace ON presentations(workspace_id, updated_at DESC, id);

CREATE TABLE presentation_references (
  workspace_id uuid NOT NULL,
  presentation_id uuid NOT NULL,
  asset_id uuid NOT NULL,
  PRIMARY KEY (presentation_id, asset_id),
  FOREIGN KEY (workspace_id, presentation_id) REFERENCES presentations(workspace_id, id),
  FOREIGN KEY (workspace_id, asset_id) REFERENCES image_assets(workspace_id, id)
);
CREATE INDEX presentation_references_asset ON presentation_references(asset_id);

ALTER TABLE planning_jobs
  ALTER COLUMN project_id DROP NOT NULL,
  ADD COLUMN presentation_id uuid,
  ADD COLUMN presentation_draft jsonb,
  ADD COLUMN presentation_applied_revision integer,
  ADD CONSTRAINT planning_jobs_target CHECK ((project_id IS NULL) <> (presentation_id IS NULL)),
  ADD CONSTRAINT planning_jobs_presentation FOREIGN KEY (workspace_id, presentation_id)
    REFERENCES presentations(workspace_id, id),
  ADD CONSTRAINT planning_jobs_presentation_operation UNIQUE (presentation_id, request_key),
  ADD CONSTRAINT planning_jobs_presentation_result CHECK (presentation_draft IS NULL OR presentation_id IS NOT NULL);
CREATE INDEX planning_jobs_presentation_history
  ON planning_jobs(presentation_id, created_at DESC, id) WHERE presentation_id IS NOT NULL;
