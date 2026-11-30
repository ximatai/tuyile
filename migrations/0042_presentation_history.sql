CREATE TABLE presentation_versions (
  workspace_id uuid NOT NULL,
  presentation_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision >= 0),
  document jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (presentation_id, revision),
  UNIQUE (workspace_id, presentation_id, revision),
  FOREIGN KEY (workspace_id, presentation_id) REFERENCES presentations(workspace_id, id)
);
CREATE TABLE presentation_version_references (
  workspace_id uuid NOT NULL,
  presentation_id uuid NOT NULL,
  revision integer NOT NULL,
  asset_id uuid NOT NULL,
  PRIMARY KEY (presentation_id, revision, asset_id),
  FOREIGN KEY (workspace_id, presentation_id, revision)
    REFERENCES presentation_versions(workspace_id, presentation_id, revision) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, asset_id) REFERENCES image_assets(workspace_id, id)
);
CREATE INDEX presentation_version_references_asset
  ON presentation_version_references(asset_id, presentation_id);
INSERT INTO presentation_versions(workspace_id,presentation_id,revision,document,created_at)
SELECT workspace_id,id,revision,document,updated_at FROM presentations;
INSERT INTO presentation_version_references(workspace_id,presentation_id,revision,asset_id)
SELECT r.workspace_id,r.presentation_id,p.revision,r.asset_id
FROM presentation_references r JOIN presentations p
  ON p.workspace_id=r.workspace_id AND p.id=r.presentation_id;
