## Purpose

Lets an AI agent manage translations, commentaries and datasets in the API on a user's behalf. It has the same abilities and the same limits as that user has in the dashboard.

## ADDED Requirements

### Requirement: MCP endpoint
The publisher SHALL serve an MCP server over Streamable HTTP at `/mcp`. It SHALL accept OAuth 2.1 access tokens issued by the publisher's authorization server, which supports PKCE and dynamic client registration and signs users in with Supabase. It SHALL also accept personal access tokens. Requests without credentials SHALL get `401` with a `WWW-Authenticate` header that points to the protected resource metadata.

#### Scenario: First connection from an MCP client
- **WHEN** an MCP client connects to `/mcp` without a token
- **THEN** it can discover the authorization server, register itself, send the user through Supabase sign-in and a consent screen that lists the scopes and groups, and then call tools

#### Scenario: Headless agent
- **WHEN** an agent connects with `Authorization: Bearer fubp_…`
- **THEN** its tools act as the token's user, limited by the token's scopes and groups

### Requirement: Same permissions as REST
Every MCP tool SHALL call the same service function, and run the same policy check, as the matching REST endpoint. A tool call that isn't permitted SHALL return a tool error with the same error code that REST would return.

#### Scenario: Editor tries to add a member
- **WHEN** an agent acting for an editor calls `add_group_member`
- **THEN** the tool returns an error with the code `forbidden`, and the membership doesn't change

### Requirement: Tools
The MCP server SHALL offer at least these tools:

| Tool | Purpose | Annotations |
|---|---|---|
| `whoami` | The user, admin flag, groups and roles, and token scopes | read-only |
| `list_groups`, `get_group` | Groups the user can see, and their members | read-only |
| `create_group`, `archive_group` | Admin only | |
| `invite_group_member`, `set_group_member_role`, `remove_group_member` | Owner or admin | destructive (remove) |
| `list_resources`, `get_resource` | Filter by group, kind, status and text. Includes live revision, status and API links | read-only |
| `create_resource` | Kind, ID, group, initial metadata | |
| `create_revision` | Start a revision. Optional `from_version` to start from an earlier source version's files, `base_revision` for a metadata-only change, and `message` | |
| `put_revision_file` | Inline text or base64 file content, up to 5 MB | |
| `get_upload_url` | Presigned PUT URL for a large file | |
| `import_revision_from_url` | Fetch a zip or a file from an https URL | |
| `list_revision_files`, `delete_revision_file` | Manage an open revision's files | |
| `list_source_versions` | Every source version of a resource: number, message, author, import state, published or not | read-only |
| `get_source_manifest`, `get_source_file` | One version's file list (from the database), or one file's content (text, or base64 up to 5 MB) | read-only |
| `get_source_download_url` | Presigned URL for a large file or a whole version as a zip | read-only |
| `purge_source_version` | Admin only. Requires `reason` and `confirm: true` | destructive |
| `submit_revision` | Start validation, and return `job_id` | |
| `get_job` | Job state, progress and errors | read-only |
| `get_revision` | State, stats and the validation report | read-only |
| `get_preview` | One generated API file of a ready revision, such as `books.json` or `GEN/1.json` | read-only |
| `diff_revision` | Summary of what publishing would change: files added, changed or removed, and books and verses changed | read-only |
| `publish_revision` | Publish or roll back. Requires `confirm: true` | destructive |
| `unpublish_resource`, `delete_resource` | Require `confirm: true` | destructive |
| `list_approvals`, `approve_publish`, `reject_publish` | Admin only | |
| `adopt_resource`, `move_resource` | Admin only | |
| `list_audit_log` | Within the user's groups, or everything for admins | read-only |

#### Scenario: Agent publishes a new translation end to end
- **WHEN** an agent acting for an editor calls `create_resource`, `create_revision`, `put_revision_file` for `metadata.json` and each USFM book, then `submit_revision`, polls `get_job` until it succeeds, checks `get_preview` for `GEN/1.json`, and calls `publish_revision` with `confirm: true`
- **THEN** the translation is live in the API, or is waiting for approval if the group requires it, and every step is in the audit log with `via = 'mcp'`

#### Scenario: Publish without confirmation
- **WHEN** an agent calls `publish_revision` without `confirm: true`
- **THEN** the tool returns the `diff_revision` summary and an error that asks for confirmation, and publishes nothing

### Requirement: Reference documents for agents
The MCP server SHALL offer read-only resources with the metadata JSON Schema, the accepted source formats with examples, the list of book IDs, and the license requirements. These are what an agent needs to produce input that is valid on the first try.

#### Scenario: Agent reads the metadata schema
- **WHEN** an agent reads `fubapi://docs/metadata-schema`
- **THEN** it receives the JSON Schema that `submit_revision` validates `metadata.json` against
