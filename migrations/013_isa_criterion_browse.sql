ALTER TABLE isa_criterion_projection ADD COLUMN search_text TEXT NOT NULL DEFAULT '';

UPDATE isa_criterion_projection
SET search_text = lower(
  display_key || ' ' || coalesce((
    SELECT json_extract(revision_json, '$.content.statement')
    FROM isa_component_revisions
    WHERE revision_id = isa_criterion_projection.criterion_revision_id
  ), '')
);

CREATE INDEX idx_isa_criterion_browse
  ON isa_criterion_projection(artifact_id, manifest_revision_id, display_key, criterion_id);
