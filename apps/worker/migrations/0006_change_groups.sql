ALTER TABLE ai_activity ADD COLUMN operation_group_id TEXT;
CREATE INDEX activity_changes ON ai_activity(seq DESC)
WHERE outcome='success' AND mutation_id IS NOT NULL AND revision IS NOT NULL AND resource IS NOT NULL;
