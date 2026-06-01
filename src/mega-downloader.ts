import { createWriteStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

import { File as MegaFile } from 'megajs';

const SUPPORTED_MEGA_HOSTS = new Set([
  'mega.nz',
  'www.mega.nz',
  'mega.co.nz',
  'www.mega.co.nz'
]);

function printUsage(): void {
  console.error('Usage: npm run mega:download -- <mega-url> [output-path]');
}

function normalizeMegaUrl(rawUrl: string): string {
  let parsedUrl: URL;

  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error('Expected a valid MEGA URL.');
  }

  if (!SUPPORTED_MEGA_HOSTS.has(parsedUrl.hostname)) {
    throw new Error(`Unsupported host "${parsedUrl.hostname}". Expected a MEGA link.`);
  }

  if (parsedUrl.pathname.startsWith('/embed/')) {
    const [, , downloadId] = parsedUrl.pathname.split('/');

    if (!downloadId) {
      throw new Error('Could not extract the MEGA file id from the embed URL.');
    }

    return `https://mega.nz/file/${downloadId}${parsedUrl.hash}`;
  }

  return parsedUrl.toString();
}

function sanitizeFilename(fileName: string): string {
  const cleaned = fileName
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned || 'downloaded-file';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIndex = -1;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${value.toFixed(value >= 10 ? 1 : 2)} ${units[unitIndex]}`;
}

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const rawValue = process.env[name];

  if (!rawValue) {
    return fallback;
  }

  const parsedValue = Number.parseInt(rawValue, 10);
  return Number.isInteger(parsedValue) && parsedValue > 0 ? parsedValue : fallback;
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await stat(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function nextAvailablePath(targetPath: string): Promise<string> {
  if (!(await pathExists(targetPath))) {
    return targetPath;
  }

  const parsedPath = path.parse(targetPath);

  for (let index = 1; index < 1000; index += 1) {
    const candidatePath = path.join(
      parsedPath.dir,
      `${parsedPath.name} (${index})${parsedPath.ext}`
    );

    if (!(await pathExists(candidatePath))) {
      return candidatePath;
    }
  }

  throw new Error(`Could not find a free output name for ${targetPath}.`);
}

type OutputPlan = {
  alreadyComplete: boolean;
  outputPath: string;
  resumeBytes: number;
};

async function planOutputFile(targetPath: string, totalBytes: number): Promise<OutputPlan> {
  try {
    const existingTarget = await stat(targetPath);

    if (!existingTarget.isFile()) {
      return {
        alreadyComplete: false,
        outputPath: await nextAvailablePath(targetPath),
        resumeBytes: 0
      };
    }

    if (existingTarget.size === totalBytes) {
      return {
        alreadyComplete: true,
        outputPath: targetPath,
        resumeBytes: existingTarget.size
      };
    }

    if (existingTarget.size < totalBytes) {
      return {
        alreadyComplete: false,
        outputPath: targetPath,
        resumeBytes: existingTarget.size
      };
    }

    return {
      alreadyComplete: false,
      outputPath: await nextAvailablePath(targetPath),
      resumeBytes: 0
    };
  } catch {
    return {
      alreadyComplete: false,
      outputPath: targetPath,
      resumeBytes: 0
    };
  }
}

async function resolveOutputPlan(
  outputArg: string | undefined,
  originalFileName: string,
  totalBytes: number
): Promise<OutputPlan> {
  const safeFileName = sanitizeFilename(originalFileName);

  if (!outputArg) {
    const downloadsDir = path.resolve(process.cwd(), 'downloads');
    await mkdir(downloadsDir, { recursive: true });
    return planOutputFile(path.join(downloadsDir, safeFileName), totalBytes);
  }

  const resolvedOutput = path.resolve(process.cwd(), outputArg);
  const outputLooksLikeDirectory =
    outputArg.endsWith('/') || outputArg.endsWith(path.sep);

  if (outputLooksLikeDirectory) {
    await mkdir(resolvedOutput, { recursive: true });
    return planOutputFile(path.join(resolvedOutput, safeFileName), totalBytes);
  }

  try {
    const existingTarget = await stat(resolvedOutput);

    if (existingTarget.isDirectory()) {
      return planOutputFile(path.join(resolvedOutput, safeFileName), totalBytes);
    }
  } catch {
    // If the path does not exist we will create its parent directory below.
  }

  await mkdir(path.dirname(resolvedOutput), { recursive: true });
  return planOutputFile(resolvedOutput, totalBytes);
}

function renderProgress(bytesLoaded: number, bytesTotal: number): void {
  const percent = bytesTotal === 0 ? 0 : (bytesLoaded / bytesTotal) * 100;
  process.stdout.write(
    `\rDownloading... ${percent.toFixed(1)}% (${formatBytes(bytesLoaded)} / ${formatBytes(bytesTotal)})`
  );
}

type ProgressUpdate = {
  bytesLoaded: number;
  bytesTotal: number;
};

async function main(): Promise<void> {
  const [, , inputUrl, outputArg] = process.argv;

  if (!inputUrl) {
    printUsage();
    process.exitCode = 1;
    return;
  }

  const normalizedUrl = normalizeMegaUrl(inputUrl);
  const file = MegaFile.fromURL(normalizedUrl);

  await file.loadAttributes();

  if (file.directory) {
    throw new Error('Folder links are not supported by this downloader.');
  }

  if (!file.name || typeof file.size !== 'number') {
    throw new Error('MEGA returned incomplete file metadata.');
  }

  const outputPlan = await resolveOutputPlan(outputArg, file.name, file.size);
  const maxConnections = readPositiveIntegerEnv('MEGA_MAX_CONNECTIONS', 8);

  if (outputPlan.alreadyComplete) {
    console.log(`File already downloaded: ${outputPlan.outputPath}`);
    return;
  }

  console.log(`File: ${file.name}`);
  console.log(`Size: ${formatBytes(file.size)}`);
  console.log(`Saving to: ${outputPlan.outputPath}`);

  if (outputPlan.resumeBytes > 0) {
    console.log(`Resuming from: ${formatBytes(outputPlan.resumeBytes)}`);
  }

  console.log(`Connections: ${maxConnections}`);

  const downloadStream = file.download({
    forceHttps: true,
    maxConnections,
    start: outputPlan.resumeBytes
  });

  let lastRenderedAt = 0;
  downloadStream.on('progress', ({ bytesLoaded, bytesTotal }: ProgressUpdate) => {
    const now = Date.now();
    if (now - lastRenderedAt < 250 && bytesLoaded < bytesTotal) {
      return;
    }

    lastRenderedAt = now;
    renderProgress(outputPlan.resumeBytes + bytesLoaded, bytesTotal);
  });

  await pipeline(
    downloadStream,
    createWriteStream(outputPlan.outputPath, {
      flags: outputPlan.resumeBytes > 0 ? 'a' : 'w'
    })
  );
  renderProgress(file.size, file.size);
  process.stdout.write('\n');

  console.log(`Download complete: ${outputPlan.outputPath}`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Download failed: ${message}`);
  process.exitCode = 1;
});
