import path from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import {
    getDefaultLogFilePath,
    getLogDirectory,
    startLogFile,
} from './log-file';

describe('getLogDirectory()', () => {
    it('should use the XDG state directory on Linux', () => {
        expect(getLogDirectory('linux', {}, '/home/me')).toBe(
            '/home/me/.local/state/helloao/logs'
        );
        expect(
            getLogDirectory('linux', { XDG_STATE_HOME: '/state' }, '/home/me')
        ).toBe('/state/helloao/logs');
    });

    it('should ignore a relative XDG_STATE_HOME', () => {
        expect(
            getLogDirectory('linux', { XDG_STATE_HOME: 'state' }, '/home/me')
        ).toBe('/home/me/.local/state/helloao/logs');
    });

    it('should use ~/Library/Logs on macOS', () => {
        expect(getLogDirectory('darwin', {}, '/Users/me')).toBe(
            '/Users/me/Library/Logs/helloao'
        );
    });

    it('should use LOCALAPPDATA on Windows', () => {
        expect(
            getLogDirectory(
                'win32',
                { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' },
                'C:\\Users\\me'
            )
        ).toBe('C:\\Users\\me\\AppData\\Local\\helloao\\Logs');
        expect(getLogDirectory('win32', {}, 'C:\\Users\\me')).toBe(
            'C:\\Users\\me\\AppData\\Local\\helloao\\Logs'
        );
    });

    it('should prefer HELLOAO_LOG_DIR', () => {
        expect(
            getLogDirectory('darwin', { HELLOAO_LOG_DIR: '/logs' }, '/Users/me')
        ).toBe(path.resolve('/logs'));
    });
});

describe('getDefaultLogFilePath()', () => {
    it('should name the file after the command and time', () => {
        expect(
            getDefaultLogFilePath(
                'sync',
                new Date('2026-12-16T16:02:12.763Z'),
                '/logs'
            )
        ).toBe(path.join('/logs', 'sync-2026-12-16T16-02-12-763Z.log'));
    });
});

describe('startLogFile()', () => {
    let dir: string;

    beforeEach(() => {
        dir = mkdtempSync(path.join(tmpdir(), 'helloao-log-'));
    });

    afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    it('should copy stdout and stderr to the file until it is stopped', () => {
        const stdout = jest
            .spyOn(process.stdout, 'write')
            .mockImplementation(() => true);
        const stderr = jest
            .spyOn(process.stderr, 'write')
            .mockImplementation(() => true);
        const filePath = path.join(dir, 'nested', 'sync.log');
        try {
            const logFile = startLogFile(filePath, ['Command: sync']);
            process.stdout.write('hello\n');
            process.stderr.write(Buffer.from('oops\n'));
            logFile.stop(1);
            process.stdout.write('after\n');

            expect(stdout).toHaveBeenCalledWith(
                'hello\n',
                undefined,
                undefined
            );
        } finally {
            stdout.mockRestore();
            stderr.mockRestore();
        }

        const content = readFileSync(filePath, 'utf-8');
        expect(content).toMatch(/^Started at .+\nCommand: sync\n\n/);
        expect(content).toContain('hello\noops\n');
        expect(content).toMatch(/Finished at .+ with exit code 1\n$/);
        expect(content).not.toContain('after');
    });

    it('should append to an existing file', () => {
        const filePath = path.join(dir, 'sync.log');
        const stdout = jest
            .spyOn(process.stdout, 'write')
            .mockImplementation(() => true);
        try {
            const first = startLogFile(filePath);
            process.stdout.write('first\n');
            first.stop();
            const second = startLogFile(filePath);
            process.stdout.write('second\n');
            second.stop();
        } finally {
            stdout.mockRestore();
        }

        const content = readFileSync(filePath, 'utf-8');
        expect(content).toContain('first\n');
        expect(content).toContain('second\n');
    });
});
