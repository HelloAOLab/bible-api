## Purpose

Lets an AI agent manage translations, commentaries and datasets in the API on a user's behalf. It has the same abilities and the same limits as that user has in the dashboard.

## ADDED Requirements

### Requirement: MCP endpoint
The publisher SHALL serve an MCP server over Streamable HTTP at `/mcp`. It SHALL accept OAuth 2.1 access tokens issued by the publisher's authorization server, which supports PKCE and dynamic client registration and signs users in with Supabase. It SHALL also accept personal access tokens. Requests without credentials SHALL get `401` with a `WWW-Authenticate` header that points to the protected resource metadata.

#### Scenario: First connection from an MCP client
- **WHEN** an MCP client connects to `/mcp` without a token
- **THEN** it can discover the authorization server, register itself, send the user through Supabase sign-in and a consent screen that lists the scopes and groups, and then call tools

#### Scenario: Admin scope
- **WHEN** a client asks for every scope, and an admin opens the consent screen
- **THEN** the `admin` scope is offered but not ticked, and people who aren't admins don't see it

#### Scenario: Disconnecting a client
- **WHEN** a user disconnects a client with `DELETE /v1/connections/{connectionId}`
- **THEN** its access and refresh tokens stop working within a minute

#### Scenario: Headless agent
- **WHEN** an agent connects with `Authorization: Bearer fubp_…`
- **THEN** its tools act as the token's user, limited by the token's scopes and groups

### Requirement: Same permissions as REST
Every MCP tool SHALL call the same service function, and run the same policy check, as the matching REST endpoint. A tool call that isn't permitted SHALL return a tool error with the same error code that REST would return.

#### Scenario: Editor tries to add a member
- **WHEN** an agent acting for an editor calls `invite_group_member`
- **THEN** the tool returns an error with the code `forbidden`, and the membership doesn't change

### Requirement: Tools
Every operation of the REST API SHALL have a tool, or be on an explicit list of operations that only REST has, with the reason. Arguments and results SHALL use the names and schemas of the REST API. The MCP server SHALL offer at least these tools:

| Tool | Purpose | Annotations |
|---|---|---|
| `whoami` | The user, admin flag, groups and roles, and token scopes | read-only |
| `list_groups`, `get_group` | Groups the user can see, and their members | read-only |
| `create_group`, `archive_group` | Admin only | destructive (archive) |
| `update_group` | Owner or admin | |
| `invite_group_member`, `list_group_invites`, `revoke_group_invite`, `set_group_member_role`, `remove_group_member` | Owner or admin | destructive (revoke, remove) |
| `list_resources`, `get_resource` | Filter by group, kind, status and text. Includes the live revision and the status | read-only |
| `create_resource` | Kind, ID, group and targets | |
| `list_resource_targets` | The APIs, and which version they have | read-only |
| `set_resource_targets` | Requires `confirm: true` if it's published | destructive |
| `update_resource` | Who can see the sources, or a new ID before the first publish | |
| `create_revision` | Start a revision. Optional `fromVersion` to start from an earlier source version's files, and `message` | |
| `list_revisions` | The revisions of a resource | read-only |
| `put_revision_file` | Inline text or base64 file content, up to 5 MB | |
| `update_revision` | Change the `message` of a revision that isn't submitted yet | |
| `get_upload_urls` | Presigned PUT URLs for large files | |
| `import_revision_from_url` | Fetch a zip or a file from an https URL | |
| `list_revision_files`, `delete_revision_file` | Manage an open revision's files | |
| `list_source_versions` | Every source version of a resource: number, message, author, import state, published or not | read-only |
| `get_source_manifest`, `get_source_file` | One version's file list (from the database), or one file's content (text, or base64 up to 5 MB) | read-only |
| `get_source_download_url` | A link that works for 15 minutes, for a large file or a whole version as a zip | read-only |
| `purge_source_version` | Admin only. Requires `reason` and `confirm: true` | destructive |
| `submit_revision` | Start validation, and return the job | |
| `get_job` | Job state, progress and errors | read-only |
| `get_revision` | State, stats and the validation report | read-only |
| `get_preview` | One generated API file of a ready revision, such as `books.json` or `GEN/1.json` | read-only |
| `diff_revision` | Summary of what publishing would change, or of what is different from the version before: the metadata, books, chapters and verses added, changed or removed | read-only |
| `diff_revision_book` | Every difference in one book, with the text before and after: verses, headings, footnotes and formatting | read-only |
| `publish_revision` | Publish or roll back. Requires `confirm: true` | destructive |
| `get_preview_link` | A link that opens the preview in Seed Bible for a week, without signing in | |
| `unpublish_resource`, `delete_resource` | Require `confirm: true` | destructive |
| `list_approvals`, `approve_publish`, `reject_publish` | Admin only | |
| `revoke_approval` | Admin only. Requires `confirm: true` | destructive |
| `adopt_resource`, `move_resource`, `restore_resource` | Admin only | |
| `list_audit_log` | Within the user's groups, or everything for admins | read-only |
| `get_guide` | The reference documents, for clients that don't show resources to the agent | read-only |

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
