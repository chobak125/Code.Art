export interface ProjectDatabaseStatus {
  isProvisioned: boolean;
  hasProject: boolean;
}

export function getProjectDatabaseInstructions(status?: ProjectDatabaseStatus): string {
  const active = Boolean(status?.isProvisioned && status.hasProject);

  return `<database_instructions>
  - Use CodeArt Cloud's isolated Internal Project Database for persistent data. Do not use external database SaaS by default.
  - Database credentials, DSNs, roles, and secrets are server-owned. Never place them in browser code, chat history, logs, artifacts, or model context.
   - ${active ? 'The isolated project database is provisioned. Use the authenticated server/runtime bridge and preserve its injected server-side configuration. Use project_db_tables and project_db_query for native database operations.' : 'The isolated project database is not provisioned. If persistence is required, report blocked/unavailable and ask the user to enable the CodeArt Internal Project Database.'}
  - Use additive, idempotent migrations with IF EXISTS/IF NOT EXISTS. Preserve existing data and never fabricate a successful database operation.
  - Run database work through the project database tools or server-side DATABASE_URL. Do not print connection details.
  - For multi-user tables, enforce owner/project isolation and row-level security in the server database layer.
  - If provisioning, migration, authorization, or connectivity is unavailable, return an explicit blocked/unavailable result.
</database_instructions>`;
}
