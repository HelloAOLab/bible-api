import {
    Client,
    StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { exports } from 'cloudflare:workers';
import { afterEach } from 'vitest';

const clients: Client[] = [];
afterEach(async () => {
    await Promise.all(clients.splice(0).map((c) => c.close()));
});

/** Connects a real MCP client. It checks everything that tools return against their output schemas. */
export async function connectMcp(token: string): Promise<Client> {
    const client = new Client({ name: 'test-client', version: '1' });
    await client.connect(
        new StreamableHTTPClientTransport(
            new URL('https://publisher.test/mcp'),
            {
                fetch: (input, init) =>
                    exports.default.fetch(new Request(input, init)),
                requestInit: { headers: { Authorization: `Bearer ${token}` } },
            }
        )
    );
    clients.push(client);
    // The client only checks outputs once it knows the schemas.
    await client.listTools();
    return client;
}

export interface ToolResult<T> {
    /** What the tool returned, or null if it failed. */
    output: T;
    code: string | undefined;
    summary: unknown;
}

export async function callTool<T = unknown>(
    client: Client,
    name: string,
    args: Record<string, unknown> = {}
): Promise<ToolResult<T>> {
    const result = await client.callTool({ name, arguments: args });
    const [content] = result.content;
    const text = content?.type === 'text' ? content.text : '';
    if (!result.isError) {
        return {
            output: result.structuredContent as T,
            code: undefined,
            summary: undefined,
        };
    }
    try {
        const body = JSON.parse(text) as {
            error: { code: string };
            summary?: unknown;
        };
        return {
            output: null as T,
            code: body.error.code,
            summary: body.summary,
        };
    } catch {
        // The arguments don't match the schema.
        return { output: null as T, code: text, summary: undefined };
    }
}

export async function expectTool<T>(
    client: Client,
    name: string,
    args?: Record<string, unknown>
): Promise<T> {
    const { output, code } = await callTool<T>(client, name, args);
    if (code !== undefined) {
        throw new Error(`${name}: ${code}`);
    }
    return output;
}
