import type {
    McpServer,
    StandardSchemaWithJSON,
    ToolAnnotations,
} from '@modelcontextprotocol/server';
import { getOpenApiMetadata } from '@asteasolutions/zod-to-openapi';
import { z } from '@hono/zod-openapi';
import { errorBody, toPublisherError } from '../error-body.js';
import { limitRate } from '../limit-rate.js';
import type { ServiceContext } from '../services/context.js';

/** How a tool affects things. It decides the annotations and the rate limit. */
export type ToolKind = 'read' | 'write' | 'upload' | 'destructive';

export interface ToolDefinition<
    I extends z.ZodObject = z.ZodObject,
    O extends z.ZodObject = z.ZodObject,
> {
    readonly name: string;
    readonly title: string;
    readonly description: string;
    readonly kind: ToolKind;
    /** The operations of the REST API that it stands for. A test makes sure that all are covered. */
    readonly operations: readonly string[];
    readonly input: I;
    readonly output: O;
    readonly run: (
        service: ServiceContext,
        input: z.output<I>
    ) => Promise<z.input<O>>;
}

/** Makes sure that what a tool returns has the type that it declares. Checked by the compiler, and again on each call. */
export function defineTool<I extends z.ZodObject, O extends z.ZodObject>(
    tool: ToolDefinition<I, O>
): ToolDefinition {
    return tool;
}

/** Thrown by tools that need `confirm: true`. The summary says what would happen. */
export class ConfirmationRequired extends Error {
    constructor(
        message: string,
        readonly summary: object
    ) {
        super(message);
    }
}

export const confirm = z
    .boolean()
    .optional()
    .describe(
        'Leave this out first, and you only get a summary of what would happen. Show it to the user. Set this to true once they have agreed'
    );

const ANNOTATIONS: Record<ToolKind, ToolAnnotations> = {
    read: { readOnlyHint: true, openWorldHint: false },
    write: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
    },
    upload: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
    },
    destructive: {
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: false,
    },
};

export function registerTool(
    server: McpServer,
    tool: ToolDefinition,
    service: ServiceContext,
    limiters: Pick<Env, 'WRITE_LIMITER' | 'UPLOAD_LIMITER'>
) {
    server.registerTool(
        tool.name,
        {
            title: tool.title,
            description: tool.description,
            annotations: ANNOTATIONS[tool.kind],
            inputSchema: withCompactJson(tool.input),
            outputSchema: withCompactJson(tool.output),
        },
        async (input) => {
            try {
                if (tool.kind !== 'read') {
                    await limitRate(
                        tool.kind === 'upload'
                            ? limiters.UPLOAD_LIMITER
                            : limiters.WRITE_LIMITER,
                        service.principal.userId
                    );
                }
                // Parsing removes what isn't declared, so nothing gets out by accident.
                const output = tool.output.parse(
                    await tool.run(service, input)
                );
                return {
                    content: [{ type: 'text', text: JSON.stringify(output) }],
                    structuredContent: output,
                };
            } catch (error) {
                const body =
                    error instanceof ConfirmationRequired
                        ? {
                              error: {
                                  code: 'confirmation_required',
                                  message: error.message,
                              },
                              summary: error.summary,
                          }
                        : errorBody(toPublisherError(error as Error));
                return {
                    isError: true,
                    content: [{ type: 'text', text: JSON.stringify(body) }],
                };
            }
        }
    );
}

const compactSchemas = new WeakMap<z.ZodType, StandardSchemaWithJSON>();

/**
 * Agents read the schemas of all tools, so these are as short as possible: without the long patterns that only repeat
 * the format, without the dialect, and with the descriptions of the REST API.
 */
function withCompactJson<T extends z.ZodObject>(
    schema: T
): StandardSchemaWithJSON<z.input<T>, z.output<T>> {
    let compact = compactSchemas.get(schema);
    if (!compact) {
        const json = {
            input: toCompactJson(schema, 'input'),
            output: toCompactJson(schema, 'output'),
        };
        compact = {
            '~standard': {
                ...schema['~standard'],
                jsonSchema: {
                    input: () => json.input,
                    output: () => json.output,
                },
            },
        };
        compactSchemas.set(schema, compact);
    }
    return compact as StandardSchemaWithJSON<z.input<T>, z.output<T>>;
}

export function toCompactJson(
    schema: z.ZodType,
    io: 'input' | 'output'
): Record<string, unknown> {
    // MCP says that this dialect is the default.
    const { $schema, ...json } = z.toJSONSchema(schema, {
        io,
        override: ({ zodSchema, jsonSchema }) => {
            const { description } = getOpenApiMetadata(
                zodSchema as unknown as z.ZodType
            ) as { description?: string };
            if (description) {
                jsonSchema.description ??= description;
            }
            if (jsonSchema.format) {
                delete jsonSchema.pattern;
            }
            // They would only say that nothing is an ID, or a message.
            if (jsonSchema.minLength === 1) {
                delete jsonSchema.minLength;
            }
            if (Math.abs(jsonSchema.minimum ?? 0) >= 2 ** 31) {
                delete jsonSchema.minimum;
            }
            if (Math.abs(jsonSchema.maximum ?? 0) >= 2 ** 31 - 1) {
                delete jsonSchema.maximum;
            }
        },
    });
    return json;
}
