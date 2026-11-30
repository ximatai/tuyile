ALTER TABLE external_agent_tokens
 DROP CONSTRAINT external_agent_tokens_scopes_check,
 ADD CONSTRAINT external_agent_tokens_scopes_check CHECK (
   'canvas:read'=ANY(scopes)
   AND scopes <@ ARRAY['canvas:read','canvas:write','images:generate','images:download','presentations:manage']
   AND (project_id IS NULL OR NOT (scopes && ARRAY['images:download','presentations:manage']))
 );
