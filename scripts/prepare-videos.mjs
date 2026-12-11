import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const VIDEOS_DIR = path.join(ROOT_DIR, 'public/videos');
const POSTERS_DIR = path.join(VIDEOS_DIR, 'posters');
const CONCURRENCY = Math.max(2, Math.min(4, Math.floor(os.cpus().length / 2) || 2));

async function exists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function processVideo(webmName) {
  const base = webmName.replace(/\.webm$/i, '');
  const srcPath = path.join(VIDEOS_DIR, webmName);
  const mp4Path = path.join(VIDEOS_DIR, `${base}.mp4`);
  const posterPath = path.join(POSTERS_DIR, `${base}.webp`);

  const jobs = [];
  if (!(await exists(posterPath))) {
    jobs.push(
      execFileAsync('ffmpeg', [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        srcPath,
        '-frames:v',
        '1',
        '-c:v',
        'libwebp',
        '-quality',
        '78',
        posterPath,
      ])
    );
  }

  if (!(await exists(mp4Path))) {
    jobs.push(
      execFileAsync('ffmpeg', [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        srcPath,
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-profile:v',
        'main',
        '-crf',
        '24',
        '-preset',
        'fast',
        '-vf',
        'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-an',
        '-movflags',
        '+faststart',
        mp4Path,
      ])
    );
  }

  if (jobs.length > 0) {
    await Promise.all(jobs);
  }
  return base;
}

async function main() {
  const startedAt = performance.now();
  await fs.mkdir(POSTERS_DIR, { recursive: true });
  const entries = await fs.readdir(VIDEOS_DIR);
  const webmFiles = entries.filter((name) => name.endsWith('.webm')).sort();

  let cursor = 0;
  let completed = 0;

  async function worker() {
    while (cursor < webmFiles.length) {
      const idx = cursor++;
      const name = webmFiles[idx];
      await processVideo(name);
      completed++;
      console.log(`[media:videos] (${completed}/${webmFiles.length}) ${name}`);
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);
  console.log(`[media:videos] Done ${webmFiles.length} videos in ${elapsedSec}s`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('[media:videos] Failed:', err);
    process.exit(1);
  });
}
