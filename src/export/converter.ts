// Runs the converter image (docker/converter): one container per step.
//
// - execFile with no shell. Every argument is fixed in this file: no file name,
//   path or text from a resume or a posting ever reaches a command line.
// - docker is run by its absolute path, found in the PATH's absolute folders
//   only. On Windows a bare "docker" would be looked for in the current folder
//   first.
// - Each container has no network, a read-only root, every capability dropped,
//   no-new-privileges, the image's non-root user, memory, CPU and process
//   limits, and --pull never (a missing image is an error, never a download).
// - The only folder mounted is a fresh temp folder from withWorkDir, at /work.
//   withWorkDir deletes it afterwards, whatever happens.

import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const CONVERTER_IMAGE = 'callback-converter:local';

/** The fixed file names inside the work folder. */
export const WORK_FILES = { docx: 'resume.docx', pdf: 'resume.pdf' } as const;

export type ConverterStep = 'docx-to-pdf' | 'pdf-info' | 'pdf-fonts' | 'pdf-text';

const STEPS: Record<ConverterStep, { argv: readonly string[]; timeoutMs: number }> = {
  'docx-to-pdf': {
    argv: [
      'soffice',
      '--headless',
      '--norestore',
      '--nolockcheck',
      '-env:UserInstallation=file:///tmp/lo-profile',
      '--convert-to',
      'pdf:writer_pdf_Export',
      '--outdir',
      '/work',
      `/work/${WORK_FILES.docx}`,
    ],
    timeoutMs: 120_000,
  },
  'pdf-info': { argv: ['pdfinfo', `/work/${WORK_FILES.pdf}`], timeoutMs: 30_000 },
  'pdf-fonts': { argv: ['pdffonts', `/work/${WORK_FILES.pdf}`], timeoutMs: 30_000 },
  'pdf-text': { argv: ['pdftotext', '-enc', 'UTF-8', `/work/${WORK_FILES.pdf}`, '-'], timeoutMs: 30_000 },
};

const WORK_DIR_PREFIX = 'callback-convert-';
const WORK_DIR_NAME = /^callback-convert-[A-Za-z0-9]{6}$/;

/**
 * Creates a fresh temp folder, runs `fn` with it, and deletes the folder
 * afterwards, whether `fn` succeeds or throws.
 */
export async function withWorkDir<T>(fn: (workDir: string) => Promise<T>): Promise<T> {
  const base = await realpath(tmpdir());
  const workDir = await mkdtemp(path.join(base, WORK_DIR_PREFIX));
  try {
    return await fn(workDir);
  } finally {
    await rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** Refuses any folder that isn't a work folder made by withWorkDir. */
async function checkWorkDir(workDir: string): Promise<void> {
  const base = await realpath(tmpdir());
  if (
    !path.isAbsolute(workDir) ||
    path.dirname(workDir) !== base ||
    !WORK_DIR_NAME.test(path.basename(workDir)) ||
    workDir.includes(',') ||
    (await realpath(workDir)) !== workDir
  ) {
    throw new Error('The converter only mounts a work folder made by withWorkDir.');
  }
}

function dockerRunArgs(workDir: string, containerName: string, argv: readonly string[]): string[] {
  return [
    'run',
    '--rm',
    '--pull',
    'never',
    '--name',
    containerName,
    '--network',
    'none',
    '--read-only',
    '--tmpfs',
    '/tmp:rw,noexec,nosuid,nodev,size=256m',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--memory',
    '1g',
    '--pids-limit',
    '256',
    '--cpus',
    '2',
    '--mount',
    `type=bind,source=${workDir},target=/work`,
    CONVERTER_IMAGE,
    ...argv,
  ];
}

/**
 * The absolute path of the docker program, from the PATH's absolute folders.
 * Relative entries (such as "." or an empty one) are skipped, and so is the
 * current folder, which a bare "docker" would search first on Windows.
 */
export async function findDocker(env: Record<string, string | undefined> = process.env): Promise<string> {
  const program = process.platform === 'win32' ? 'docker.exe' : 'docker';
  for (const dir of (env.PATH ?? '').split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir)) continue;
    const candidate = path.join(dir, program);
    const info = await stat(candidate).catch(() => undefined);
    if (info?.isFile()) return candidate;
  }
  throw new Error('Docker is not installed, or docker is not on the PATH.');
}

let dockerPath: Promise<string> | undefined;

interface ExecResult {
  stdout: string;
  stderr: string;
}

async function execDocker(args: string[], timeoutMs: number): Promise<ExecResult> {
  dockerPath ??= findDocker();
  const docker = await dockerPath.catch((error: unknown) => {
    dockerPath = undefined; // look again next time
    throw error;
  });
  return new Promise((resolve, reject) => {
    execFile(
      docker,
      args,
      { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, windowsHide: true, encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error) reject(Object.assign(error, { stdout, stderr }));
        else resolve({ stdout, stderr });
      },
    );
  });
}

/** The last line of a tool's error output, cut short: enough to say what failed. */
function lastLine(text: string): string {
  const lines = text.trim().split(/\r?\n/);
  return (lines.at(-1) ?? '').slice(0, 300);
}

/** Runs one converter step on the files in `workDir` and returns its standard output. */
export async function runConverterStep(workDir: string, step: ConverterStep): Promise<string> {
  await checkWorkDir(workDir);
  const { argv, timeoutMs } = STEPS[step];
  const containerName = `callback-convert-${randomBytes(6).toString('hex')}`;
  try {
    const { stdout } = await execDocker(dockerRunArgs(workDir, containerName, argv), timeoutMs);
    return stdout;
  } catch (error) {
    const e = error as NodeJS.ErrnoException & { killed?: boolean; stderr?: string; code?: unknown };
    if (e.code === 'ENOENT' || e.stderr === undefined) {
      throw new Error(`Converter step ${step} could not start docker: ${e.message.slice(0, 200)}`);
    }
    if (e.killed) {
      // Stopping the docker client doesn't stop its container: remove it by name.
      await execDocker(['rm', '--force', containerName], 30_000).catch(() => undefined);
      throw new Error(`Converter step ${step} took longer than ${timeoutMs / 1000} s and was stopped.`);
    }
    const detail = lastLine(e.stderr ?? '');
    throw new Error(`Converter step ${step} failed (exit code ${String(e.code)})${detail ? `: ${detail}` : '.'}`);
  }
}
