import { z } from '@hono/zod-openapi';

export interface LocatedMessage {
    message: string;
    line?: number;
    column?: number;
}

/**
 * Gets the message of a parser's error, and where in the file it is.
 * @param source The contents of the file.
 */
export function findLocation(error: unknown, source = ''): LocatedMessage {
    if (error instanceof Error && 'issues' in error) {
        return { message: z.prettifyError(error as z.ZodError) };
    }
    const message = error instanceof Error ? error.message : String(error);

    // The USFM converter: "(line, column, token) message". saxes: "line:column: message".
    const start =
        /^\((\d+), (\d+)(?:, [^)]*)?\) (.*)$/s.exec(message) ??
        /^(\d+):(\d+): (.*)$/s.exec(message);
    if (start) {
        return {
            message: start[3] ?? message,
            line: Number(start[1]),
            column: Number(start[2]),
        };
    }

    // JSON.parse().
    const position = /at position (\d+)/.exec(message)?.[1];
    if (position !== undefined) {
        const before = source.slice(0, Number(position)).split('\n');
        return {
            message,
            line: before.length,
            column: (before.at(-1)?.length ?? 0) + 1,
        };
    }
    return { message };
}
