## Purpose

Decides who can change which translations, commentaries and datasets through the publisher, and records who did.

## ADDED Requirements

### Requirement: Supabase sign-in
The publisher SHALL accept Supabase Auth access tokens as `Authorization: Bearer <jwt>`. It SHALL verify each token's signature against the Supabase project's JWKS and check its issuer, its `authenticated` audience and its expiry. On the first authenticated request from a new user, the publisher SHALL create a `profiles` row for them.

#### Scenario: Expired token
- **WHEN** a request carries a Supabase access token whose `exp` has passed
- **THEN** the publisher responds `401` with an error code of `token_expired`, and does nothing else

#### Scenario: Token from another project
- **WHEN** a request carries a JWT signed by a key that is not in the configured project's JWKS
- **THEN** the publisher responds `401`

### Requirement: Groups and roles
Every resource SHALL belong to exactly one group. A group member SHALL have the role `owner` or `editor`. Owners and editors SHALL be able to create, update, publish, unpublish and delete their group's resources. Only owners SHALL be able to invite, remove or change the role of members, or change group settings. A group SHALL always keep at least one owner.

#### Scenario: Editor publishes in their group
- **WHEN** an editor of group `bible-society-x` publishes a ready revision of a resource in that group
- **THEN** the publish job starts

#### Scenario: Member of another group
- **WHEN** an owner of group A tries to create a revision for a resource in group B
- **THEN** the publisher responds `403` with an error code of `forbidden`, and creates nothing

#### Scenario: Last owner leaves
- **WHEN** the only owner of a group tries to remove themselves, or change their role to `editor`
- **THEN** the request is rejected with `409` and the code `last_owner`

### Requirement: Admins
A user whose `profiles.is_admin` is true SHALL be allowed every action on every group and resource. Only admins SHALL create or archive groups, move resources between groups, adopt resources from the CLI, approve first publishes, revoke approvals, and grant or revoke admin.

#### Scenario: Admin fixes another group's translation
- **WHEN** an admin who belongs to no group publishes a revision of a resource in group A
- **THEN** the publish job starts, and the audit log records the admin as the actor

### Requirement: Permissions read live
The publisher SHALL load a principal's admin flag and group memberships from the database on every request. It SHALL NOT trust any token claim for them.

#### Scenario: Removed member keeps a token
- **WHEN** a user is removed from a group while they still hold a valid personal access token
- **THEN** their next request that uses the token for that group's resources is rejected with `403`

### Requirement: Personal access tokens
Users SHALL be able to create, list and revoke personal access tokens. A token's secret SHALL be shown only once, and the publisher SHALL store only its SHA-256 hash. A token SHALL carry scopes (`read`, `write`, `publish`, `members`, `admin`) and MAY be limited to a list of groups. What a token can do SHALL be the intersection of its scopes and groups with the user's current permissions.

#### Scenario: Read-only token
- **WHEN** a request that uses a token with only the `read` scope tries to submit a revision
- **THEN** the publisher responds `403` with the code `insufficient_scope`

#### Scenario: Admin scope held by a non-admin
- **WHEN** a non-admin creates a token with the `admin` scope and uses it to create a group
- **THEN** the request is rejected with `403`

### Requirement: Invitations
Owners SHALL be able to invite people by email with a role. An invite SHALL expire after 7 days, and it SHALL work once only. It SHALL be accepted only by a signed-in user whose verified email matches the invite.

#### Scenario: Invite accepted
- **WHEN** a user whose verified email is `translator@example.org` accepts a valid invite to group A as `editor`
- **THEN** they become an editor of group A, and the invite is marked accepted

### Requirement: Audit log
Every change made through the publisher SHALL write an audit entry in the same database transaction as the change. The entry SHALL record the time, the actor, the channel (`web`, `api`, `mcp` or `system`), the token used, the action, the group, the target and the details. Group members SHALL be able to read their group's entries, and admins SHALL be able to read every entry. Entries SHALL NOT be editable or deletable through the publisher.

#### Scenario: Publish through MCP
- **WHEN** an agent publishes a revision through the MCP endpoint
- **THEN** an audit entry is written with `via = 'mcp'`, the user the agent acts for, the OAuth client name, and the revision ID

### Requirement: Database not exposed directly
Row-level security SHALL be enabled on every publisher table with no policies for the `anon` or `authenticated` roles, so that Supabase's Data API returns no publisher data.

#### Scenario: Direct Data API query
- **WHEN** a signed-in user queries `/rest/v1/resources` on the Supabase project with their access token
- **THEN** the response contains no rows
