import path from 'node:path';
import os from 'node:os';
import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs';

/**
 * The name of the directory that the CLI's logs are written to inside the standard log location.
 */
export const LOG_APP_NAME = 'helloao';

/**
 * Gets the standard directory for the CLI's log files on the given platform:
 * - Linux and other Unix systems: $XDG_STATE_HOME/helloao/logs (~/.local/state/helloao/logs by default)
 * - macOS: ~/Library/Logs/helloao
 * - Windows: %LOCALAPPDATA%\helloao\Logs (~\AppData\Local\helloao\Logs by default)
 * The HELLOAO_LOG_DIR environment variable overrides it.
 * @param platform The platform. Defaults to the current one.
 * @param env The environment variables. Defaults to the current ones.
 * @param home The home directory. Defaults to the current user's.
 */
export function getLogDirectory(
    platform: NodeJS.Platform = process.platform,
    env: NodeJS.ProcessEnv = process.env,
    home: string = os.homedir()
): string {
    if (env.HELLOAO_LOG_DIR) {
        return path.resolve(env.HELLOAO_LOG_DIR);
    }

    if (platform === 'darwin') {
        return path.join(home, 'Library', 'Logs', LOG_APP_NAME);
    }

    if (platform === 'win32') {
        const localAppData =
            env.LOCALAPPDATA || path.win32.join(home, 'AppData', 'Local');
        return path.win32.join(localAppData, LOG_APP_NAME, 'Logs');
    }

    const stateHome =
        env.XDG_STATE_HOME && path.isAbsolute(env.XDG_STATE_HOME)
            ? env.XDG_STATE_HOME
            : path.join(home, '.local', 'state');
    return path.join(stateHome, LOG_APP_NAME, 'logs');
}

/**
 * Gets the default path of the log file for a run of the given command, e.g. "sync-2026-12-16T16-02-12-763Z.log".
 * @param command The name of the command.
 * @param date The time that the command started.
 * @param dir The directory of the log file. Defaults to getLogDirectory().
 */
export function getDefaultLogFilePath(
    command: string,
    date: Date = new Date(),
    dir: string = getLogDirectory()
): string {
    const stamp = date.toISOString().replace(/[:.]/g, '-');
    return path.join(dir, `${command}-${stamp}.log`);
}

/**
 * A log file that receives a copy of everything the process writes to stdout and stderr.
 */
export interface LogFile {
    /**
     * The path to the log file.
     */
    path: string;

    /**
     * Stops copying the output and closes the log file.
     * @param exitCode The exit code to record at the end of the file.
     */
    stop(exitCode?: number): void;
}

/**
 * Starts copying everything the process writes to stdout and stderr to the given file,
 * so the output of a command isn't lost when the terminal is closed or scrolls away.
 * The file is written synchronously, so it is complete even if the process crashes.
 * New runs never overwrite the file; they append to it.
 * @param filePath The path to the log file.
 * @param header The lines to write at the start of the log, like the command line.
 */
export function startLogFile(filePath: string, header: string[] = []): LogFile {
    const fullPath = path.resolve(filePath);
    mkdirSync(path.dirname(fullPath), { recursive: true });
    const fd = openSync(fullPath, 'a');
    let open = true;

    const write = (chunk: any, encoding?: any) => {
        if (!open) {
            return;
        }
        try {
            writeSync(
                fd,
                typeof chunk === 'string'
                    ? Buffer.from(
                          chunk,
                          typeof encoding === 'string'
                              ? (encoding as BufferEncoding)
                              : 'utf-8'
                      )
                    : chunk
            );
        } catch {
            // A failure to write the log must never stop the command.
        }
    };

    const tee = (stream: NodeJS.WriteStream) => {
        const original = stream.write;
        stream.write = function (chunk: any, encoding?: any, cb?: any) {
            write(chunk, encoding);
            return original.call(stream, chunk, encoding, cb);
        } as typeof stream.write;
        return () => {
            stream.write = original;
        };
    };

    write(
        [`Started at ${new Date().toISOString()}`, ...header, '']
            .map((l) => l + '\n')
            .join('')
    );
    const restoreStdout = tee(process.stdout);
    const restoreStderr = tee(process.stderr);

    return {
        path: fullPath,
        stop(exitCode?: number) {
            if (!open) {
                return;
            }
            restoreStdout();
            restoreStderr();
            write(
                `\nFinished at ${new Date().toISOString()}${exitCode === undefined ? '' : ` with exit code ${exitCode}`}\n`
            );
            open = false;
            closeSync(fd);
        },
    };
}
