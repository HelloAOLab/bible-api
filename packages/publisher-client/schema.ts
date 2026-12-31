// Generated from the publisher's OpenAPI document. Run `pnpm openapi` in packages/publisher to update it.

export interface paths {
    '/healthz': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Check that the database and the buckets can be reached */
        get: operations['getHealth'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/admins': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the admins (admins only) */
        get: operations['listAdmins'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/admins/{userId}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Make someone an admin (admins only) */
        put: operations['grantAdmin'];
        post?: never;
        /** Remove someone's admin access (admins only) */
        delete: operations['revokeAdmin'];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/approvals': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the requests to publish new resources: your groups', or all for admins */
        get: operations['listApprovals'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/approvals/{approvalId}/approve': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Approve a request, and publish it (admins only) */
        post: operations['approve'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/approvals/{approvalId}/reject': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Reject a request (admins only) */
        post: operations['reject'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/approvals/{approvalId}/revoke': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Take back an approval, and take the resource out of the API (admins only)
         * @description The resource needs a new approval before it can be published again.
         */
        post: operations['revokeApproval'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/audit': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Read the audit log, newest first */
        get: operations['listAudit'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/config': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get how to sign in, and where the MCP server and the API are */
        get: operations['getConfig'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/connections': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the apps that you let use your account through MCP */
        get: operations['listConnections'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/connections/{connectionId}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Disconnect an app (only while signed in) */
        delete: operations['revokeConnection'];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/groups': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List your groups, or every group for admins */
        get: operations['listGroups'];
        put?: never;
        /** Create a group, with yourself as its first owner (admins only) */
        post: operations['createGroup'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/groups/{groupId}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a group */
        get: operations['getGroup'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Change a group's settings (owners), or archive it (admins) */
        patch: operations['updateGroup'];
        trace?: never;
    };
    '/v1/groups/{groupId}/invites': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List a group's open invites (owners) */
        get: operations['listInvites'];
        put?: never;
        /**
         * Invite someone by email (owners)
         * @description Replaces the person's open invite to the group, if they have one. The invite works once, for 7 days.
         */
        post: operations['createInvite'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/groups/{groupId}/invites/{inviteId}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Revoke an open invite (owners) */
        delete: operations['revokeInvite'];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/groups/{groupId}/members': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List a group's members */
        get: operations['listMembers'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/groups/{groupId}/members/{userId}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Remove a member (owners), or leave a group */
        delete: operations['removeMember'];
        options?: never;
        head?: never;
        /** Change a member's role (owners) */
        patch: operations['updateMember'];
        trace?: never;
    };
    '/v1/invites/{token}/accept': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Accept an invite (only while signed in)
         * @description Only works for the person whose verified email address the invite was sent to.
         */
        post: operations['acceptInvite'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/jobs/{jobId}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get the state of a job */
        get: operations['getJob'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/me': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get the current user, their groups and what the credential allows */
        get: operations['getMe'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/proposals': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List your proposals, and the ones for your groups */
        get: operations['listProposals'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/proposals/{proposalId}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a proposal and its files */
        get: operations['getProposal'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/proposals/{proposalId}/accept': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Accept a proposal
         * @description Adds its files to the newest version, in a new revision. That one is checked, and has to be published like any other.
         */
        post: operations['acceptProposal'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/proposals/{proposalId}/files/{path}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Read a file of a proposal that is not decided yet */
        get: operations['getProposalFile'];
        /**
         * Add or replace a file of a proposal
         * @description The body is the file. It can have at most 5242880 bytes. Use upload URLs for larger ones.
         */
        put: operations['putProposalFile'];
        post?: never;
        /**
         * Remove a file from a proposal
         * @description If the path ends with "/", such as "audio/hays/", everything in that folder is removed.
         */
        delete: operations['deleteProposalFile'];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/proposals/{proposalId}/reject': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Reject a proposal. The person who made it can read why */
        post: operations['rejectProposal'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/proposals/{proposalId}/submit': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Send a proposal to the group. Its files cannot change afterwards */
        post: operations['submitProposal'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/proposals/{proposalId}/upload-urls': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Get URLs to upload files to, which are valid for 15 minutes */
        post: operations['createProposalUploadUrls'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/proposals/{proposalId}/withdraw': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Take back your own proposal */
        post: operations['withdrawProposal'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/resources': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the resources of the Free Use Bible API, and all of your groups' resources */
        get: operations['listResources'];
        put?: never;
        /** Create a draft resource in a group */
        post: operations['createResource'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/resources/{kind}/{id}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a resource */
        get: operations['getResource'];
        put?: never;
        post?: never;
        /** Delete a resource. Its ID can't be reused. If it's published, a job unpublishes it first */
        delete: operations['deleteResource'];
        options?: never;
        head?: never;
        /** Change a resource's settings. The ID only until it's published */
        patch: operations['updateResource'];
        trace?: never;
    };
    '/v1/resources/{kind}/{id}/adopt': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Let a group manage a resource that the CLI publishes (admins only) */
        post: operations['adoptResource'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/resources/{kind}/{id}/move': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Move a resource to another group (admins only) */
        post: operations['moveResource'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/resources/{kind}/{id}/proposals': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Propose audio for a translation of any group
         * @description Anyone who can see it can do this. Upload the files, then submit it. Its group decides within 60 days, or it expires.
         */
        post: operations['createProposal'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/resources/{kind}/{id}/restore': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Bring back a deleted resource, unpublished (admins only) */
        post: operations['restoreResource'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/resources/{kind}/{id}/revisions': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the revisions of a resource, newest first */
        get: operations['listRevisions'];
        put?: never;
        /** Start a new revision. Upload its files, then submit it */
        post: operations['createRevision'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/resources/{kind}/{id}/sources': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List every version of the sources, newest first */
        get: operations['listSources'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/resources/{kind}/{id}/sources/{number}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a version of the sources, with its files */
        get: operations['getSource'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/resources/{kind}/{id}/sources/{number}/files/{path}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Download one file of a version */
        get: operations['getSourceFile'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/resources/{kind}/{id}/sources/{number}/purge': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Remove the files of a version for good (admins only) */
        post: operations['purgeSource'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/resources/{kind}/{id}/sources/{number}/zip': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Download a version as a zip */
        get: operations['getSourceZip'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/resources/{kind}/{id}/targets': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the APIs, and what they have of a resource */
        get: operations['listResourceTargets'];
        /**
         * Choose the APIs that a resource is in
         * @description If it's published, a job adds the live revision to the new ones, and takes it out of the others. Adding the Free Use Bible API to something that was published without it always needs an admin's approval. Then the response has the request, and nothing changes yet.
         */
        put: operations['setResourceTargets'];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/resources/{kind}/{id}/unpublish': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Take a resource out of every API. Its revisions stay */
        post: operations['unpublishResource'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/resources/{kind}/{id}/upstream': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** See where a translation gets its updates from */
        get: operations['getResourceUpstream'];
        /**
         * Keep a translation up to date with a source
         * @description The source is checked every night. Changes that were made here are kept, unless the source has changed the same files. Updates are made on behalf of the user who has set this last.
         */
        put: operations['connectResourceUpstream'];
        post?: never;
        /** Stop updating a translation. Its revisions stay */
        delete: operations['disconnectResourceUpstream'];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/resources/{kind}/{id}/upstream/check': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Look for an update now, instead of in the next night */
        post: operations['checkResourceUpstream'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/resources/{kind}/{id}/upstream/dismiss': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Decide against an update
         * @description The next one is only made once the source has changed again.
         */
        post: operations['dismissResourceUpdate'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/revisions/{revisionId}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a revision, with its files and its import report */
        get: operations['getRevision'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Change what a revision says about its changes, until it is submitted */
        patch: operations['updateRevision'];
        trace?: never;
    };
    '/v1/revisions/{revisionId}/diff': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get what publishing the revision would change, or what is different from the version before it */
        get: operations['diffRevision'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/revisions/{revisionId}/diff/{bookId}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get every difference in one book: verses, headings, footnotes and formatting */
        get: operations['diffRevisionBook'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/revisions/{revisionId}/files/{path}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Read a file of a revision that was not submitted yet
         * @description The files of a submitted revision are the ones of the source version with the same number.
         */
        get: operations['getRevisionFile'];
        /**
         * Add or replace a file of a revision
         * @description The body is the file. It can have at most 5242880 bytes. Use upload URLs for larger ones.
         */
        put: operations['putRevisionFile'];
        post?: never;
        /**
         * Remove a file from a revision
         * @description If the path ends with "/", such as "audio/hays/", everything in that folder is removed.
         */
        delete: operations['deleteRevisionFile'];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/revisions/{revisionId}/import-url': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Add the files of a zip from a website, or a single file */
        post: operations['importUrl'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/revisions/{revisionId}/preview-link': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Make a link to the preview that works without signing in, for a week
         * @description Everyone who has the link can read the revision until it expires, or until the user who made it can no longer read it.
         */
        post: operations['createPreviewLink'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/revisions/{revisionId}/publish': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Publish a revision. An earlier one can be published again (rollback)
         * @description The first publish of a resource may need an admin's approval. Then the response has the request instead of a job.
         */
        post: operations['publishRevision'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/revisions/{revisionId}/submit': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Store the files permanently, and check them
         * @description The revision's files can't be changed afterwards. The job ends when the revision is ready or failed.
         */
        post: operations['submitRevision'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/revisions/{revisionId}/upload-urls': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Get URLs to upload files to, which are valid for 15 minutes */
        post: operations['createUploadUrls'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/system/destinations/{destination}/rebuild': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Rebuild the merged files, such as available_translations.json, and wait until it is done */
        post: operations['rebuildDestination'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/system/owned-ids': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the resources that the CLI has to leave alone */
        get: operations['listOwnedIds'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/system/publications': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List everything that is in the destination */
        get: operations['listPublications'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/system/publications/{kind}/{id}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a publication with its files and its parts of the merged files */
        get: operations['getPublication'];
        /** Record what the CLI has uploaded for a resource */
        put: operations['putCliPublication'];
        post?: never;
        /** Record that the CLI removes a resource. Rebuild before deleting its files */
        delete: operations['removeCliPublication'];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/tokens': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List your personal access tokens */
        get: operations['listTokens'];
        put?: never;
        /** Create a personal access token (only while signed in) */
        post: operations['createToken'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/tokens/{tokenId}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Revoke a personal access token (only while signed in) */
        delete: operations['revokeToken'];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/upstreams': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the translations of your groups that get updates */
        get: operations['listUpstreams'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/upstreams/connect': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Connect the published translations of a group with their sources (admins only)
         * @description Only the ones that have the ID and the website that a source has, and that are not connected yet.
         */
        post: operations['connectMatchingUpstreams'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/upstreams/mode': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Change what happens to the updates of a whole group (admins only)
         * @description Updates that are waiting without a reason are published soon after the mode was changed to "publish".
         */
        post: operations['changeUpstreamModes'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/upstreams/providers': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the sources (admins only) */
        get: operations['listUpstreamProviders'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/upstreams/providers/{provider}': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Choose the group that gets drafts of what is new at a source (admins only) */
        put: operations['configureUpstreamProvider'];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/upstreams/refresh': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Look for updates of everything now, instead of in the next night (admins only) */
        post: operations['refreshUpstreams'];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    '/v1/upstreams/translations': {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the translations that the sources have */
        get: operations['listUpstreamTranslations'];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        AcceptedInvite: {
            /** Format: uuid */
            groupId: string;
            role: components['schemas']['GroupRole'];
        };
        AcceptedProposal: {
            job: components['schemas']['Job'] & unknown;
            proposal: components['schemas']['Proposal'];
        };
        Admin: {
            displayName: string | null;
            email: string | null;
            /** Format: uuid */
            userId: string;
        };
        AdoptResource: {
            /** Format: uuid */
            groupId: string;
        };
        Approval: {
            /** Format: date-time */
            decidedAt: string | null;
            /** Format: uuid */
            decidedBy: string | null;
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            kind: 'translation' | 'commentary' | 'dataset' | 'author';
            reason: string | null;
            /** Format: date-time */
            requestedAt: string;
            /** Format: uuid */
            requestedBy: string;
            resourceId: string;
            /** Format: uuid */
            revisionId: string;
            /** @enum {string} */
            state:
                'pending' | 'approved' | 'rejected' | 'withdrawn' | 'revoked';
            targets: ('free' | 'private')[];
        };
        ApprovalRequest: components['schemas']['Approval'] & {
            /** @description What changed, according to who made the revision */
            message: string;
            /** @description The number of the revision */
            number: number;
        };
        /**
         * @default pending
         * @enum {string}
         */
        ApprovalState:
            'pending' | 'approved' | 'rejected' | 'withdrawn' | 'revoked';
        Approved: {
            approval: components['schemas']['Approval'];
            job: components['schemas']['Job'];
        };
        AuditEntry: {
            action: string;
            /** Format: uuid */
            actorUserId: string | null;
            /** Format: date-time */
            at: string;
            clientName: string | null;
            details: {
                [key: string]: unknown;
            };
            /** Format: uuid */
            groupId: string | null;
            id: number;
            target: string;
            /** Format: uuid */
            tokenId: string | null;
            /** @enum {string} */
            via: 'web' | 'api' | 'mcp' | 'system';
        };
        BookDiff: {
            /** @description The revision that it is compared with */
            base: {
                number: number;
                /** Format: uuid */
                revisionId: string;
            } | null;
            bookId: string;
            /**
             * @description Null if the book is the same
             * @enum {string|null}
             */
            change: 'added' | 'changed' | 'removed' | null;
            /** @description Only the chapters that change. Empty if the whole book is added or removed */
            chapters: {
                /** @enum {string} */
                change: 'added' | 'changed' | 'removed';
                /** @description Empty if the whole chapter is added or removed */
                differences: {
                    after: string | null;
                    before: string | null;
                    /** @enum {string} */
                    change: 'added' | 'changed' | 'removed';
                    /**
                     * @description "formatting" if the words are the same, but not the paragraphs, poetry, words of Jesus or places of footnotes. "audio" for the recording or the timings of a reader. "details" for the date, place and credits of a part of a text
                     * @enum {string}
                     */
                    type:
                        | 'introduction'
                        | 'subtitle'
                        | 'heading'
                        | 'verse'
                        | 'formatting'
                        | 'footnote'
                        | 'audio'
                        | 'details';
                    /** @description The verse that it is in, or in front of */
                    verse: number | null;
                }[];
                number: number;
            }[];
            /**
             * @description "nothing" if there is no such revision. "unknown" if the CLI published what is in the API, so its contents can't be compared
             * @enum {string}
             */
            comparedWith:
                'live_revision' | 'previous_revision' | 'nothing' | 'unknown';
            /** @description What changes about the book itself, such as its name */
            fields: {
                after?: unknown;
                before?: unknown;
                field: string;
            }[];
            /** Format: uuid */
            revisionId: string;
        };
        ChangeUpdateModes: {
            /** Format: uuid */
            groupId: string;
            /**
             * @description Also change the ones that are off
             * @default false
             */
            includeOff: boolean;
            /**
             * @description "review": someone has to publish each update. "publish": it is published unless something looks wrong. "off": none
             * @enum {string}
             */
            mode: 'off' | 'review' | 'publish';
        };
        CliPublication: {
            /**
             * @description The URL of the bucket, as in the CLI's sync config
             * @example s3://ao-bible-api
             */
            destination: string;
            /** @description The paths of all files that the resource has */
            files: string[];
            generatorVersion: string;
            /** @description What the resource adds to each merged file, such as /api/available_translations.json */
            merged: {
                [key: string]: unknown;
            };
            sha256: string;
        };
        Config: {
            /**
             * Format: uri
             * @description Where the public API is. Published files are at this address, followed by their path, such as /api/eng_kjv/books.json
             */
            apiUrl: string;
            /**
             * Format: uri
             * @description What people enter in an MCP client
             */
            mcpUrl: string;
            /** @description Empty if signing in is not set up */
            supabasePublishableKey: string;
            /** Format: uri */
            supabaseUrl: string;
            /** @description The APIs that can be published to */
            targets: ('free' | 'private')[];
        };
        ConfigureUpstreamProvider: {
            /** Format: uuid */
            newGroupId: string | null;
        };
        ConnectedResource: components['schemas']['Upstream'] & {
            /** Format: uuid */
            groupId: string;
            id: string;
            kind: components['schemas']['ResourceKind'];
        };
        Connection: {
            clientName: string;
            /** Format: date-time */
            createdAt: string;
            groupIds: string[] | null;
            id: string;
            scopes: components['schemas']['Scope'][];
        };
        ConnectMatching: {
            /** Format: uuid */
            groupId: string;
            /**
             * @description "review": someone has to publish each update. "publish": it is published unless something looks wrong. "off": none
             * @enum {string}
             */
            mode: 'off' | 'review' | 'publish';
        };
        ConnectUpstream: {
            /**
             * @description "review": someone has to publish each update. "publish": it is published unless something looks wrong. "off": none
             * @enum {string}
             */
            mode: 'off' | 'review' | 'publish';
            /**
             * @description The website that it comes from. "bsb" is bereanbible.com
             * @enum {string}
             */
            provider:
                | 'bsb'
                | 'ebible'
                | 'fetch-bible'
                | 'helloao'
                | 'ibt'
                | 'wordproject';
            /**
             * @description The ID that the source uses
             * @example engwebp
             */
            sourceId: string;
        };
        CreatedInvite: {
            /**
             * Format: uri
             * @description Where the invite can be accepted. It only works for the person with the invited email address
             */
            acceptUrl: string;
            /** @description If false, send them the acceptUrl yourself */
            emailSent: boolean;
            invite: components['schemas']['Invite'];
        };
        CreatedToken: {
            /** @description The token itself. It is only shown once */
            secret: string;
            token: components['schemas']['Token'];
        };
        CreateGroup: {
            description?: string;
            name: string;
            requiresApproval?: boolean;
            slug: string;
        };
        CreateInvite: {
            /** Format: email */
            email: string;
            role: components['schemas']['GroupRole'];
        };
        CreateProposal: {
            /** @description Who has recorded it, and that they allow everybody to use and share it */
            message: string;
        };
        CreateResource: {
            /** Format: uuid */
            groupId: string;
            /**
             * @description The ID in the public API. For translations, an ISO 639-3 language code, an underscore, and 2 to 12 lowercase letters or digits. For others, 2 to 64 lowercase letters, digits and dashes
             * @example eng_kjv
             */
            id: string;
            kind: components['schemas']['ResourceKind'];
            /**
             * @description The APIs to publish to. Everything in "free" has to be in "private" too, unless an admin makes an exception. Only choose "free" if the license lets everyone use it
             * @example [
             *       "free",
             *       "private"
             *     ]
             */
            targets: ('free' | 'private')[];
        };
        CreateRevision: {
            /** @description Start with the files of this source version, so that only the changed ones have to be uploaded */
            fromVersion?: number;
            /** @description What changed */
            message?: string;
        };
        CreateToken: {
            /** Format: date-time */
            expiresAt?: string;
            /** @description Limits the token to these groups */
            groupIds?: string[];
            name: string;
            scopes: components['schemas']['Scope'][];
        };
        CreateUploadUrls: {
            files: {
                path: string;
                size: number;
            }[];
        };
        /**
         * @description The type of an entity in a dataset. Matches the collection segment of the entity API paths, so the API link for an entity can be constructed as `/api/d/{dataset}/{type}/{id}.json`.
         * @enum {string}
         */
        DatasetEntityType:
            | 'people'
            | 'places'
            | 'events'
            | 'groups'
            | 'lexicon'
            | 'categories';
        Error: {
            error: {
                /** @enum {string} */
                code:
                    | 'bad_request'
                    | 'unauthenticated'
                    | 'token_invalid'
                    | 'token_expired'
                    | 'token_revoked'
                    | 'forbidden'
                    | 'insufficient_scope'
                    | 'session_required'
                    | 'invite_email_mismatch'
                    | 'not_found'
                    | 'id_taken'
                    | 'slug_taken'
                    | 'id_locked'
                    | 'still_published'
                    | 'cli_managed'
                    | 'last_owner'
                    | 'own_admin'
                    | 'already_member'
                    | 'invite_used'
                    | 'group_archived'
                    | 'revision_not_open'
                    | 'proposal_not_open'
                    | 'proposal_decided'
                    | 'job_in_progress'
                    | 'upload_missing'
                    | 'unchanged'
                    | 'destination_not_synced'
                    | 'not_publishable'
                    | 'not_published'
                    | 'not_deleted'
                    | 'not_cli_managed'
                    | 'publisher_managed'
                    | 'approval_decided'
                    | 'not_approved'
                    | 'invite_expired'
                    | 'source_purged'
                    | 'limit_exceeded'
                    | 'unsupported_kind'
                    | 'no_files'
                    | 'invalid_path'
                    | 'url_not_allowed'
                    | 'download_failed'
                    | 'archive_invalid'
                    | 'invalid_id'
                    | 'validation_failed'
                    | 'unknown_destination'
                    | 'private_target_required'
                    | 'private_only'
                    | 'live_revision_unknown'
                    | 'author_links'
                    | 'author_credited'
                    | 'update_in_progress'
                    | 'rate_limited'
                    | 'internal'
                    | 'uploads_unavailable'
                    | 'publishing_unavailable'
                    | 'destination_busy'
                    | 'auth_unavailable';
                /** @description What is wrong, for validation_failed */
                issues?: {
                    message: string;
                    path: string;
                }[];
                /**
                 * Format: uuid
                 * @description The running job, for job_in_progress
                 */
                jobId?: string;
                /**
                 * @description For limit_exceeded
                 * @enum {string}
                 */
                limit?:
                    | 'file_size'
                    | 'module_file_size'
                    | 'inline_file_size'
                    | 'revision_size'
                    | 'file_count'
                    | 'audio_file_size'
                    | 'audio_size'
                    | 'audio_file_count'
                    | 'proposal_size'
                    | 'proposal_file_count'
                    | 'proposals_waiting'
                    | 'proposals_per_day'
                    | 'source_file_count'
                    | 'text_count'
                    | 'entity_count'
                    | 'download_size'
                    | 'expanded_size'
                    | 'upstream_size';
                message: string;
                /** @description The missing files, for upload_missing */
                paths?: string[];
                /** @enum {string} */
                requiredScope?:
                    'read' | 'write' | 'publish' | 'members' | 'admin';
            };
        };
        Group: {
            /** Format: date-time */
            archivedAt: string | null;
            /** Format: date-time */
            createdAt: string;
            /** Format: uuid */
            createdBy: string;
            description: string;
            /** Format: uuid */
            id: string;
            name: string;
            requiresApproval: boolean;
            slug: string;
        };
        /** @enum {string} */
        GroupRole: 'owner' | 'editor';
        Health: {
            checks: {
                database: boolean;
                sourcesBucket: boolean;
                stagingBucket: boolean;
            };
            /** @description The versions of the processing code, to compare with the CLI */
            codeHashes: {
                [key: string]: string;
            } | null;
            ok: boolean;
        };
        ImportUrl: {
            /** @description The path for a single file. By default, the last part of the URL */
            path?: string;
            /**
             * Format: uri
             * @description A zip, or a single file. It has to be https
             */
            url: string;
        };
        Invite: {
            /** Format: date-time */
            acceptedAt: string | null;
            /** Format: uuid */
            acceptedBy: string | null;
            /** Format: date-time */
            createdAt: string;
            email: string;
            /** Format: date-time */
            expiresAt: string;
            /** Format: uuid */
            groupId: string;
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            invitedBy: string;
            /** @enum {string} */
            role: 'owner' | 'editor';
        };
        Job: {
            /** Format: date-time */
            createdAt: string;
            /** Format: uuid */
            createdBy: string;
            error: string | null;
            failedTargets: ('free' | 'private')[];
            /** Format: date-time */
            finishedAt: string | null;
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            kind: 'translation' | 'commentary' | 'dataset' | 'author';
            publishTo: ('free' | 'private')[];
            removeFrom: ('free' | 'private')[];
            resourceId: string;
            /** Format: uuid */
            revisionId: string | null;
            /** @enum {string} */
            state: 'queued' | 'running' | 'succeeded' | 'failed';
            stepsDone: number;
            stepsTotal: number | null;
            /** @enum {string} */
            type:
                | 'import'
                | 'publish'
                | 'unpublish'
                | 'delete'
                | 'retarget'
                | 'refresh';
        };
        Me: {
            displayName: string | null;
            email: string | null;
            groups: {
                /** Format: uuid */
                id: string;
                name: string;
                role: components['schemas']['GroupRole'];
                slug: string;
            }[];
            isAdmin: boolean;
            scopes: components['schemas']['Scope'][];
            tokenGroupIds: string[] | null;
            /** Format: uuid */
            userId: string;
            /** @enum {string} */
            via: 'web' | 'api' | 'mcp';
        };
        Member: {
            /** Format: date-time */
            createdAt: string;
            displayName: string | null;
            email: string | null;
            /** @enum {string} */
            role: 'owner' | 'editor';
            /** Format: uuid */
            userId: string;
        };
        MoveResource: {
            /** Format: uuid */
            groupId: string;
        };
        PreviewLink: {
            /**
             * Format: uri
             * @description The books.json of the preview, or the texts.json of an author. Its links lead to the other files, and none of them need a credential
             */
            booksUrl: string;
            /** Format: date-time */
            expiresAt: string;
            /**
             * Format: uri
             * @description Opens the preview in Seed Bible. Null for an author
             */
            seedBibleUrl: string | null;
        };
        Proposal: {
            /** Format: date-time */
            createdAt: string;
            /** Format: uuid */
            createdBy: string;
            /** Format: date-time */
            decidedAt: string | null;
            /** Format: uuid */
            decidedBy: string | null;
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            kind: 'translation' | 'commentary' | 'dataset' | 'author';
            message: string;
            proposer: {
                displayName: string | null;
                email: string | null;
            };
            reason: string | null;
            resourceId: string;
            /** @description The revision that was made when it was accepted */
            revisionId: string | null;
            /** @enum {string} */
            state:
                | 'open'
                | 'submitted'
                | 'accepted'
                | 'rejected'
                | 'withdrawn'
                | 'expired';
            /** Format: date-time */
            submittedAt: string | null;
            /** @description What is in it. Known once it is submitted */
            summary: {
                readers: components['schemas']['ReportReader'][];
                size: number;
            } | null;
        };
        ProposalDetails: {
            /** @description For the group, while it waits: which version the files would be added to, and how many of its files they would replace */
            effect: {
                fromVersion: number;
                replaces: number;
            } | null;
            /** @description They are gone once it was decided */
            files: components['schemas']['RevisionFile'][];
            proposal: components['schemas']['Proposal'];
        };
        /** @enum {string} */
        ProposalState:
            | 'open'
            | 'submitted'
            | 'accepted'
            | 'rejected'
            | 'withdrawn'
            | 'expired';
        Publication: components['schemas']['PublicationSummary'] & {
            files: string[];
            /** @description What the resource adds to each merged file, such as /api/available_translations.json */
            merged: {
                [key: string]: unknown;
            };
        };
        PublicationSummary: components['schemas']['ResourceKey'] & {
            generatorVersion: string;
            /** @enum {string} */
            origin: 'publisher' | 'cli';
            sha256: string;
        };
        PublishResult: {
            /** @description If an admin has to approve it first. It is published as soon as they do */
            approval: components['schemas']['Approval'] | null;
            job: components['schemas']['Job'] | null;
        };
        PurgeSource: {
            reason: string;
        };
        RejectApproval: {
            reason: string;
        };
        RejectProposal: {
            reason: string;
        };
        Report: {
            /** @description The audio that was uploaded, if there is any */
            audio?: components['schemas']['ReportReader'][];
            books: components['schemas']['ReportBook'][];
            chapterCount: number;
            /** @description How many people, places and so on a dataset has, if there are any */
            entities?: {
                count: number;
                type: components['schemas']['DatasetEntityType'];
            }[];
            errorCount: number;
            /** @description The first errors. `errorCount` has the total */
            errors: components['schemas']['ReportError'][];
            /** @description How many profiles a commentary has, if there are any. They are articles about people and topics */
            profileCount?: number;
            verseCount: number;
            warningCount: number;
            /** @description The first warnings. `warningCount` has the total */
            warnings: components['schemas']['ReportWarning'][];
        };
        ReportBook: {
            chapters: number;
            id: string;
            name: string;
            path: string;
            sha256: string;
            verses: number;
        };
        ReportError: {
            book?: string;
            chapter?: number;
            /** @enum {string} */
            code:
                | 'audio_invalid'
                | 'audio_path'
                | 'data_invalid'
                | 'duplicate_book'
                | 'duplicate_chapter'
                | 'duplicate_entity'
                | 'duplicate_introduction'
                | 'duplicate_profile'
                | 'empty_book'
                | 'id_mismatch'
                | 'internal'
                | 'license_required'
                | 'metadata_invalid'
                | 'metadata_missing'
                | 'missing_book_id'
                | 'missing_book_name'
                | 'no_source_files'
                | 'not_utf8'
                | 'parse_error'
                | 'profile_invalid'
                | 'text_invalid'
                | 'timings_invalid'
                | 'too_many_entities'
                | 'too_many_files'
                | 'unknown_book';
            column?: number;
            line?: number;
            message: string;
            path?: string;
        };
        ReportReader: {
            /** @description How many chapters have a recording in this version */
            chapters: number;
            reader: string;
            /** @description How many chapters have timings in this version. The recording can also be one that the API links to */
            timings: number;
        };
        ReportWarning: {
            book?: string;
            chapter?: number;
            /** @enum {string} */
            code:
                | 'audio_unused'
                | 'author_links'
                | 'broken_link'
                | 'duplicate_verse'
                | 'empty_chapter'
                | 'extra_chapters'
                | 'ignored_file'
                | 'missing_chapters'
                | 'missing_verses'
                | 'parse_warning'
                | 'peripheral_book'
                | 'timings_count'
                | 'timings_without_audio'
                | 'unknown_field'
                | 'untimed_words';
            column?: number;
            line?: number;
            message: string;
            path?: string;
        };
        Resource: {
            /** Format: date-time */
            approvedAt: string | null;
            /** Format: uuid */
            approvedBy: string | null;
            approvedTargets: ('free' | 'private')[];
            /** Format: date-time */
            createdAt: string;
            /** Format: uuid */
            createdBy: string;
            /** Format: date-time */
            deletedAt: string | null;
            /** Format: uuid */
            groupId: string;
            id: string;
            /** @enum {string} */
            kind: 'translation' | 'commentary' | 'dataset' | 'author';
            /** Format: uuid */
            liveRevisionId: string | null;
            liveTargets: ('free' | 'private')[];
            /** @enum {string} */
            origin: 'publisher' | 'cli';
            /** @enum {string} */
            sourcesVisibility: 'group' | 'public';
            /** @enum {string} */
            status: 'draft' | 'published' | 'unpublished' | 'deleted';
            targets: ('free' | 'private')[];
            /** Format: date-time */
            updatedAt: string;
        };
        ResourceKey: {
            id: string;
            kind: components['schemas']['ResourceKind'];
        };
        /** @enum {string} */
        ResourceKind: 'translation' | 'commentary' | 'dataset' | 'author';
        /** @enum {string} */
        ResourceStatus: 'draft' | 'published' | 'unpublished' | 'deleted';
        ResourceTarget: {
            /**
             * Format: uri
             * @description Where the books.json of the resource is once it is published, or the texts.json of an author
             */
            booksUrl: string;
            /** @description Whether the resource should be there */
            isSelected: boolean;
            /** @description What is there now */
            publication: {
                /** Format: date-time */
                publishedAt: string;
                /**
                 * Format: uuid
                 * @description Null if the CLI has published it
                 */
                revisionId: string | null;
            } | null;
            /**
             * @description An API: "free" is the Free Use Bible API, which is open to everyone. "private" also has what can't be redistributed
             * @enum {string}
             */
            target: 'free' | 'private';
        };
        Revision: {
            contentSha256: string | null;
            /** Format: date-time */
            createdAt: string;
            /** Format: uuid */
            createdBy: string;
            /** Format: date-time */
            finishedAt: string | null;
            fromVersion: number | null;
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            kind: 'translation' | 'commentary' | 'dataset' | 'author';
            message: string;
            number: number;
            report: components['schemas']['Report'] | null;
            resourceId: string;
            /** @enum {string} */
            state:
                | 'open'
                | 'queued'
                | 'processing'
                | 'ready'
                | 'failed'
                | 'published'
                | 'superseded'
                | 'purged';
            /** Format: date-time */
            submittedAt: string | null;
            unchanged: boolean;
        };
        RevisionDetails: {
            files: components['schemas']['RevisionFile'][];
            /** @description The latest job of the revision */
            job: components['schemas']['Job'] | null;
            revision: components['schemas']['Revision'];
        };
        RevisionDiff: {
            /** @description The revision that it is compared with */
            base: {
                number: number;
                /** Format: uuid */
                revisionId: string;
            } | null;
            /** @description Only the books that change */
            books: {
                /** @enum {string} */
                change: 'added' | 'changed' | 'removed';
                chapters: {
                    added: number;
                    changed: number;
                    removed: number;
                };
                id: string;
                name: string;
                verses: {
                    added: number;
                    changed: number;
                    removed: number;
                };
            }[];
            /** @description The first verses that change in books that are there before and after, such as "GEN 1:1" */
            changedVerses: string[];
            chapters: {
                added: number;
                changed: number;
                removed: number;
            };
            /**
             * @description "nothing" if there is no such revision. "unknown" if the CLI published what is in the API, so its contents can't be compared
             * @enum {string}
             */
            comparedWith:
                'live_revision' | 'previous_revision' | 'nothing' | 'unknown';
            /** @description Only the collections of a dataset that change, such as its people */
            entities: {
                /** @description The first ones */
                changes: {
                    /** @enum {string} */
                    change: 'added' | 'changed' | 'removed';
                    id: string;
                    name: string;
                }[];
                counts: {
                    added: number;
                    changed: number;
                    removed: number;
                };
                type: components['schemas']['DatasetEntityType'];
            }[];
            /** Format: uuid */
            liveRevisionId: string | null;
            /** @description The fields of metadata.json that change, or of author.json */
            metadata: {
                after?: unknown;
                before?: unknown;
                field: string;
            }[];
            /** @description Only the profiles of a commentary that change. They are articles about people and topics */
            profiles: {
                /** @enum {string} */
                change: 'added' | 'changed' | 'removed';
                id: string;
                subject: string;
            }[];
            /** Format: uuid */
            revisionId: string;
            verses: {
                added: number;
                changed: number;
                removed: number;
            };
        };
        RevisionFile: {
            path: string;
            size: number;
        };
        RevisionSummary: {
            contentSha256: string | null;
            /** Format: date-time */
            createdAt: string;
            /** Format: uuid */
            createdBy: string;
            /** Format: date-time */
            finishedAt: string | null;
            fromVersion: number | null;
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            kind: 'translation' | 'commentary' | 'dataset' | 'author';
            message: string;
            number: number;
            resourceId: string;
            /** @enum {string} */
            state:
                | 'open'
                | 'queued'
                | 'processing'
                | 'ready'
                | 'failed'
                | 'published'
                | 'superseded'
                | 'purged';
            /** Format: date-time */
            submittedAt: string | null;
            unchanged: boolean;
        };
        RevokeApproval: {
            reason: string;
        };
        Revoked: {
            approval: components['schemas']['Approval'];
            /** @description Takes the resource out of the API. Null if it is not published */
            job: components['schemas']['Job'] | null;
        };
        /** @enum {string} */
        Scope: 'read' | 'write' | 'publish' | 'members' | 'admin';
        SetTargets: {
            /**
             * @description The APIs to publish to. Everything in "free" has to be in "private" too, unless an admin makes an exception. Only choose "free" if the license lets everyone use it
             * @example [
             *       "free",
             *       "private"
             *     ]
             */
            targets: ('free' | 'private')[];
        };
        SourceDetails: {
            files: components['schemas']['SourceFile'][];
            version: components['schemas']['SourceVersion'];
        };
        SourceFile: {
            path: string;
            sha256: string;
            size: number;
        };
        SourceVersion: {
            contentSha256: string | null;
            /** Format: date-time */
            createdAt: string;
            /** Format: uuid */
            createdBy: string;
            fileCount: number;
            fromVersion: number | null;
            /** @enum {string} */
            importState: 'pending' | 'ready' | 'failed';
            /** @enum {string} */
            kind: 'translation' | 'commentary' | 'dataset' | 'author';
            message: string;
            number: number;
            processorVersion: string | null;
            /** Format: date-time */
            purgedAt: string | null;
            /** Format: uuid */
            purgedBy: string | null;
            purgeReason: string | null;
            resourceId: string;
            /** Format: uuid */
            revisionId: string;
            /** @enum {string|null} */
            sourceFormat:
                | 'usfm'
                | 'usx'
                | 'codex'
                | 'mixed'
                | 'csv'
                | 'tyndale'
                | 'sword'
                | 'dataset'
                | null;
            totalBytes: number;
        };
        TargetsResult: components['schemas']['PublishResult'] & {
            resource: components['schemas']['Resource'];
        };
        Token: {
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            expiresAt: string | null;
            groupIds: string[] | null;
            /** Format: uuid */
            id: string;
            /** Format: date-time */
            lastUsedAt: string | null;
            name: string;
            prefix: string;
            scopes: ('read' | 'write' | 'publish' | 'members' | 'admin')[];
        };
        UpdateGroup: {
            /** @description Archived groups can't be changed. Admins only */
            archived?: boolean;
            description?: string;
            name?: string;
            /** @description Whether an admin has to approve the first publish of each new resource. Admins only */
            requiresApproval?: boolean;
            slug?: string;
        };
        UpdateMember: {
            role: components['schemas']['GroupRole'];
        };
        UpdateResource: {
            /**
             * @description The ID in the public API. For translations, an ISO 639-3 language code, an underscore, and 2 to 12 lowercase letters or digits. For others, 2 to 64 lowercase letters, digits and dashes
             * @example eng_kjv
             */
            id?: string;
            /**
             * @description Who can download the sources: the group, or everyone
             * @enum {string}
             */
            sourcesVisibility?: 'group' | 'public';
        };
        UpdateRevision: {
            /** @description What changed. Empty to remove it */
            message: string;
        };
        UploadUrls: {
            /** Format: date-time */
            expiresAt: string;
            uploads: {
                path: string;
                /**
                 * Format: uri
                 * @description Send the file here with PUT. It has to have the announced size
                 */
                url: string;
            }[];
        };
        Upstream: {
            /**
             * Format: date-time
             * @description When something was downloaded the last time
             */
            checkedAt: string | null;
            /** @description What went wrong, if the state is "failed" */
            error: string | null;
            /**
             * Format: date-time
             * @description Since when the source does not have it any more
             */
            goneAt: string | null;
            /**
             * @description "review": someone has to publish each update. "publish": it is published unless something looks wrong. "off": none
             * @enum {string}
             */
            mode: 'off' | 'review' | 'publish';
            name: string | null;
            /**
             * Format: uuid
             * @description The revision with the update
             */
            pendingRevisionId: string | null;
            /**
             * @description The website that it comes from. "bsb" is bereanbible.com
             * @enum {string}
             */
            provider:
                | 'bsb'
                | 'ebible'
                | 'fetch-bible'
                | 'helloao'
                | 'ibt'
                | 'wordproject';
            /** @description Why the update was not published automatically */
            reasons: (
                | 'first'
                | 'edited'
                | 'conflict'
                | 'license'
                | 'removed'
                | 'many_changes'
                | 'warnings'
                | 'approval'
                | 'publish_failed'
            )[];
            /**
             * @description The ID that the source uses
             * @example engwebp
             */
            sourceId: string;
            /**
             * @description "importing" and "publishing" are updates that are on their way, and "waiting" is one that someone has to look at
             * @enum {string}
             */
            state: 'idle' | 'importing' | 'waiting' | 'publishing' | 'failed';
            website: string | null;
        };
        UpstreamDetails: {
            /** @description Sources that have a translation with this ID */
            suggestions: {
                name: string;
                /**
                 * @description The website that it comes from. "bsb" is bereanbible.com
                 * @enum {string}
                 */
                provider:
                    | 'bsb'
                    | 'ebible'
                    | 'fetch-bible'
                    | 'helloao'
                    | 'ibt'
                    | 'wordproject';
                /**
                 * @description The ID that the source uses
                 * @example engwebp
                 */
                sourceId: string;
                website: string;
            }[];
            upstream: components['schemas']['Upstream'] | null;
        };
        UpstreamProvider: {
            /** @description Why that failed the last time */
            error: string | null;
            /**
             * Format: uuid
             * @description The group that gets drafts of translations that are new there
             */
            newGroupId: string | null;
            /**
             * @description The website that it comes from. "bsb" is bereanbible.com
             * @enum {string}
             */
            provider:
                | 'bsb'
                | 'ebible'
                | 'fetch-bible'
                | 'helloao'
                | 'ibt'
                | 'wordproject';
            /**
             * Format: date-time
             * @description When its list of translations was loaded
             */
            refreshedAt: string | null;
            translationCount: number;
        };
        UpstreamTranslation: {
            /** Format: date-time */
            firstSeenAt: string;
            language: string;
            name: string;
            /**
             * @description The website that it comes from. "bsb" is bereanbible.com
             * @enum {string}
             */
            provider:
                | 'bsb'
                | 'ebible'
                | 'fetch-bible'
                | 'helloao'
                | 'ibt'
                | 'wordproject';
            /** @description Whether the source lets others share it */
            redistributable: boolean;
            /**
             * @description The ID that the source uses
             * @example engwebp
             */
            sourceId: string;
            /** @description The ID that it has in the API, if it is there */
            translationId: string;
            website: string;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    getHealth: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Everything works */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Health'];
                };
            };
            /** @description Something is not reachable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Health'];
                };
            };
        };
    };
    listAdmins: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The admins */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        admins: components['schemas']['Admin'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    grantAdmin: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                userId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Done */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    revokeAdmin: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                userId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Done */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    listApprovals: {
        parameters: {
            query?: {
                limit?: number;
                state?: components['schemas']['ApprovalState'];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The requests */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        approvals: components['schemas']['ApprovalRequest'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    approve: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                approvalId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The request, and the job */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Approved'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    reject: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                approvalId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['RejectApproval'];
            };
        };
        responses: {
            /** @description The request */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Approval'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    revokeApproval: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                approvalId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['RevokeApproval'];
            };
        };
        responses: {
            /** @description The request, and the job */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Revoked'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description A service that it needs is not set up, or is busy */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    listAudit: {
        parameters: {
            query?: {
                before?: number;
                /** @description Only admins can leave this out */
                group?: string;
                limit?: number;
                target?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description A page of entries */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        entries: components['schemas']['AuditEntry'][];
                        /** @description The `before` of the next page */
                        next: number | null;
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    getConfig: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The settings */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Config'];
                };
            };
        };
    };
    listConnections: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The connected apps */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        connections: components['schemas']['Connection'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    revokeConnection: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                connectionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Done */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    listGroups: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The groups */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        groups: components['schemas']['Group'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    createGroup: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['CreateGroup'];
            };
        };
        responses: {
            /** @description The new group */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Group'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    getGroup: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The group */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Group'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    updateGroup: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['UpdateGroup'];
            };
        };
        responses: {
            /** @description The changed group */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Group'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    listInvites: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The invites that have not been accepted */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        invites: components['schemas']['Invite'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    createInvite: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['CreateInvite'];
            };
        };
        responses: {
            /** @description The invite */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['CreatedInvite'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    revokeInvite: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: string;
                inviteId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Done */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    listMembers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The members */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        members: components['schemas']['Member'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    removeMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: string;
                userId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Done */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    updateMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                groupId: string;
                userId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['UpdateMember'];
            };
        };
        responses: {
            /** @description Done */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    acceptInvite: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                token: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The group that was joined */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['AcceptedInvite'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It has expired, or isn't available any more */
            410: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    getJob: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                jobId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The job */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Job'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    getMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The user */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Me'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    listProposals: {
        parameters: {
            query?: {
                limit?: number;
                /** @description Only the ones that you have made, or only the ones for your groups */
                role?: 'proposer' | 'reviewer';
                state?: components['schemas']['ProposalState'];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The proposals */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        proposals: components['schemas']['Proposal'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    getProposal: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                proposalId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The proposal */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['ProposalDetails'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    acceptProposal: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                proposalId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The proposal, and the job that checks the revision */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['AcceptedProposal'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It exceeds a limit, which the response names */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    getProposalFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The path of the file. Encode slashes as %2F */
                path: string;
                proposalId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The file */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/octet-stream': string;
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    putProposalFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The path of the file. Encode slashes as %2F */
                path: string;
                proposalId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/octet-stream': string;
            };
        };
        responses: {
            /** @description The file */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['RevisionFile'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It exceeds a limit, which the response names */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    deleteProposalFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The path of the file. Encode slashes as %2F */
                path: string;
                proposalId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Done */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    rejectProposal: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                proposalId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['RejectProposal'];
            };
        };
        responses: {
            /** @description The proposal */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Proposal'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    submitProposal: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                proposalId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The proposal */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Proposal'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    createProposalUploadUrls: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                proposalId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['CreateUploadUrls'];
            };
        };
        responses: {
            /** @description A URL for each file */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['UploadUrls'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It exceeds a limit, which the response names */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not set up */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    withdrawProposal: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                proposalId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The proposal */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Proposal'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    listResources: {
        parameters: {
            query?: {
                /** @description The `next` of the previous page */
                cursor?: string;
                group?: string;
                kind?: components['schemas']['ResourceKind'];
                limit?: number;
                /** @description Part of the ID */
                q?: string;
                status?: components['schemas']['ResourceStatus'];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description A page of resources */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        next: string | null;
                        resources: components['schemas']['Resource'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    createResource: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['CreateResource'];
            };
        };
        responses: {
            /** @description The new resource */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Resource'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description A service that it needs is not set up, or is busy */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    getResource: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The resource */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Resource'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    deleteResource: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The job that deletes it */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Job'];
                };
            };
            /** @description Done */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    updateResource: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['UpdateResource'];
            };
        };
        responses: {
            /** @description The changed resource */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Resource'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    adoptResource: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['AdoptResource'];
            };
        };
        responses: {
            /** @description The resource */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Resource'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    moveResource: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['MoveResource'];
            };
        };
        responses: {
            /** @description The moved resource */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Resource'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    createProposal: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['CreateProposal'];
            };
        };
        responses: {
            /** @description The proposal, without files */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Proposal'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It exceeds a limit, which the response names */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    restoreResource: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The resource */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Resource'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    listRevisions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The revisions */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        revisions: components['schemas']['RevisionSummary'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    createRevision: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['CreateRevision'];
            };
        };
        responses: {
            /** @description The new revision */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Revision'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It has expired, or isn't available any more */
            410: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    listSources: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The versions */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        versions: components['schemas']['SourceVersion'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    getSource: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
                number: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The version */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['SourceDetails'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    getSourceFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
                number: number;
                /** @description The path of the file. Encode slashes as %2F */
                path: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The file */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/octet-stream': string;
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It has expired, or isn't available any more */
            410: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    purgeSource: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
                number: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['PurgeSource'];
            };
        };
        responses: {
            /** @description The purged version */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['SourceVersion'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It has expired, or isn't available any more */
            410: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    getSourceZip: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
                number: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The zip */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/zip': string;
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It has expired, or isn't available any more */
            410: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    listResourceTargets: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The APIs */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        targets: components['schemas']['ResourceTarget'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    setResourceTargets: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['SetTargets'];
            };
        };
        responses: {
            /** @description The resource */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['TargetsResult'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description A service that it needs is not set up, or is busy */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    unpublishResource: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The job */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Job'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description A service that it needs is not set up, or is busy */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    getResourceUpstream: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The source */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['UpstreamDetails'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    connectResourceUpstream: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['ConnectUpstream'];
            };
        };
        responses: {
            /** @description The source */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Upstream'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    disconnectResourceUpstream: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Done */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    checkResourceUpstream: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description It has started */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    dismissResourceUpdate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Done */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    getRevision: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                revisionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The revision */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['RevisionDetails'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    updateRevision: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                revisionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['UpdateRevision'];
            };
        };
        responses: {
            /** @description The revision */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Revision'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    diffRevision: {
        parameters: {
            query?: {
                /** @description Compare with the revision that is in the API, or with the version before this one */
                against?: 'live' | 'previous';
            };
            header?: never;
            path: {
                revisionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The changes */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['RevisionDiff'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    diffRevisionBook: {
        parameters: {
            query?: {
                /** @description Compare with the revision that is in the API, or with the version before this one */
                against?: 'live' | 'previous';
            };
            header?: never;
            path: {
                /** @description The ID of a book or text, or a collection such as "people" */
                bookId: string;
                revisionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The changes */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['BookDiff'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    getRevisionFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The path of the file. Encode slashes as %2F */
                path: string;
                revisionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The file */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/octet-stream': string;
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    putRevisionFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The path of the file. Encode slashes as %2F */
                path: string;
                revisionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/octet-stream': string;
            };
        };
        responses: {
            /** @description The file */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['RevisionFile'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It exceeds a limit, which the response names */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    deleteRevisionFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The path of the file. Encode slashes as %2F */
                path: string;
                revisionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Done */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    importUrl: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                revisionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['ImportUrl'];
            };
        };
        responses: {
            /** @description The files that were added */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        files: components['schemas']['RevisionFile'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It exceeds a limit, which the response names */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    createPreviewLink: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                revisionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The link */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['PreviewLink'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    publishRevision: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                revisionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The job, or the request */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['PublishResult'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description A service that it needs is not set up, or is busy */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    submitRevision: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                revisionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The job that imports the revision */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Job'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    createUploadUrls: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                revisionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['CreateUploadUrls'];
            };
        };
        responses: {
            /** @description A URL for each file */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['UploadUrls'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It exceeds a limit, which the response names */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not set up */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    rebuildDestination: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The URL of the bucket, as in the CLI's sync config */
                destination: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description It is done */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        /** @description The files that changed */
                        uploaded: string[];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description A service that it needs is not set up, or is busy */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    listOwnedIds: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The resources */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        resources: components['schemas']['ResourceKey'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    listPublications: {
        parameters: {
            query: {
                /** @description The URL of the bucket, as in the CLI's sync config */
                destination: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The publications */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        publications: components['schemas']['PublicationSummary'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description A service that it needs is not set up, or is busy */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    getPublication: {
        parameters: {
            query: {
                /** @description The URL of the bucket, as in the CLI's sync config */
                destination: string;
            };
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The publication */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Publication'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description A service that it needs is not set up, or is busy */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    putCliPublication: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['CliPublication'];
            };
        };
        responses: {
            /** @description Done */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description A service that it needs is not set up, or is busy */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    removeCliPublication: {
        parameters: {
            query: {
                /** @description The URL of the bucket, as in the CLI's sync config */
                destination: string;
            };
            header?: never;
            path: {
                id: string;
                kind: components['schemas']['ResourceKind'];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Done */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description A service that it needs is not set up, or is busy */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    listTokens: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The tokens that have not been revoked */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        tokens: components['schemas']['Token'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    createToken: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['CreateToken'];
            };
        };
        responses: {
            /** @description The token and its secret */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['CreatedToken'];
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    revokeToken: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                tokenId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Done */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    listUpstreams: {
        parameters: {
            query?: {
                /** @description The `next` of the previous page */
                cursor?: string;
                limit?: number;
                /** @description The website that it comes from. "bsb" is bereanbible.com */
                provider?:
                    | 'bsb'
                    | 'ebible'
                    | 'fetch-bible'
                    | 'helloao'
                    | 'ibt'
                    | 'wordproject';
                /** @description "importing" and "publishing" are updates that are on their way, and "waiting" is one that someone has to look at */
                state?:
                    'idle' | 'importing' | 'waiting' | 'publishing' | 'failed';
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The translations */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        next: string | null;
                        upstreams: components['schemas']['ConnectedResource'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    connectMatchingUpstreams: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['ConnectMatching'];
            };
        };
        responses: {
            /** @description How many were connected */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        connected: number;
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    changeUpstreamModes: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['ChangeUpdateModes'];
            };
        };
        responses: {
            /** @description How many were changed */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        changed: number;
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    listUpstreamProviders: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The sources */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        providers: components['schemas']['UpstreamProvider'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    configureUpstreamProvider: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The website that it comes from. "bsb" is bereanbible.com */
                provider:
                    | 'bsb'
                    | 'ebible'
                    | 'fetch-bible'
                    | 'helloao'
                    | 'ibt'
                    | 'wordproject';
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                'application/json': components['schemas']['ConfigureUpstreamProvider'];
            };
        };
        responses: {
            /** @description The sources */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        providers: components['schemas']['UpstreamProvider'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It does not exist */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description It conflicts with the current state */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    refreshUpstreams: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description It has started */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
    listUpstreamTranslations: {
        parameters: {
            query?: {
                /** @description The `next` of the previous page */
                cursor?: string;
                limit?: number;
                /** @description Only the ones that are not here yet */
                missing?: 'true' | 'false';
                /** @description The website that it comes from. "bsb" is bereanbible.com */
                provider?:
                    | 'bsb'
                    | 'ebible'
                    | 'fetch-bible'
                    | 'helloao'
                    | 'ibt'
                    | 'wordproject';
                /** @description Part of the ID or name, or a language code */
                q?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The translations */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': {
                        next: string | null;
                        translations: components['schemas']['UpstreamTranslation'][];
                    };
                };
            };
            /** @description The credential is missing, expired, revoked or not valid */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Not allowed for this user or token */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description The request is not valid */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
            /** @description Too many requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    'application/json': components['schemas']['Error'];
                };
            };
        };
    };
}
