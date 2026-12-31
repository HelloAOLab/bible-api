import {
    Client,
    StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';

export type CallTool = <T = Record<string, unknown>>(
    name: string,
    args?: Record<string, unknown>
) => Promise<T>;

/** A tool returned an error. */
export class ToolError extends Error {
    constructor(
        readonly tool: string,
        readonly code: string,
        message: string
    ) {
        super(`${tool}: ${code}: ${message}`);
    }
}

/**
 * These scripts publish things, so they don't run against a publisher that publishes to the real API.
 * Reads the settings that they share.
 */
export async function readSettings() {
    // The generated types say that the settings of the Worker are always set here.
    const settings: Record<string, string | undefined> = process.env;
    const { PUBLISHER_URL, PUBLISHER_TOKEN, GROUP } = settings;
    if (!PUBLISHER_URL || !PUBLISHER_TOKEN || !GROUP) {
        throw new Error(
            'PUBLISHER_URL, PUBLISHER_TOKEN and GROUP are required'
        );
    }
    if (new URL(PUBLISHER_URL).hostname !== 'localhost') {
        // The address of the publisher doesn't say which bucket it has.
        const response = await fetch(new URL('/v1/config', PUBLISHER_URL));
        const { apiUrl } = await response.json<{ apiUrl: string }>();
        if (!new URL(apiUrl).hostname.includes('staging')) {
            throw new Error(`This would publish to ${apiUrl}`);
        }
    }
    return {
        url: new URL('/mcp', PUBLISHER_URL).href,
        token: PUBLISHER_TOKEN,
        group: GROUP,
    };
}

/** Connects to the publisher. The client checks everything that tools return against their output schemas. */
export async function connect(url: string, token: string) {
    const client = new Client({ name: 'publisher-scripts', version: '1' });
    await client.connect(
        new StreamableHTTPClientTransport(new URL(url), {
            requestInit: { headers: { Authorization: `Bearer ${token}` } },
        })
    );
    const { tools } = await client.listTools();
    const call: CallTool = async <T>(
        name: string,
        args: Record<string, unknown> = {}
    ) => {
        const result = await client.callTool({ name, arguments: args });
        if (result.isError) {
            const [content] = result.content;
            const text = content?.type === 'text' ? content.text : '';
            let code = 'invalid_call';
            try {
                ({ code } = (
                    JSON.parse(text) as { error: { code: string } }
                ).error);
            } catch {
                // The arguments don't match the schema.
            }
            throw new ToolError(name, code, text);
        }
        return result.structuredContent as T;
    };
    return { call, tools, close: () => client.close() };
}

/** A new ID each time, because the ID of a deleted translation can't be used again. */
export function newId(): string {
    return `eng_t${Date.now().toString(36).slice(-7)}${Math.random().toString(36).slice(2, 5).padEnd(3, '0')}`;
}

/** Removes what a script has published. */
export async function removeTranslation(call: CallTool, id: string) {
    await call('delete_resource', { id, confirm: true });
}
