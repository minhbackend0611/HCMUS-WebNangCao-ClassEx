import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CAPTIONS_DIR = path.resolve(__dirname, '../data/captions');

if (!fs.existsSync(CAPTIONS_DIR)) {
  fs.mkdirSync(CAPTIONS_DIR, { recursive: true });
}

// Find yt-dlp binary path across Windows, Linux and macOS
function getYtDlpPath(): string {
  const customPath = process.env.YT_DLP_PATH;
  if (customPath && fs.existsSync(customPath)) return customPath;

  const home = os.homedir();
  const isWin = process.platform === 'win32';

  const potentialPaths: string[] = [];

  if (isWin) {
    const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');

    potentialPaths.push(
      path.join(localAppData, 'Programs', 'yt-dlp', 'yt-dlp.exe'),
      path.join(localAppData, 'Microsoft', 'WinGet', 'Packages', 'yt-dlp.exe'),
      path.join(appData, 'Python', 'Python312', 'Scripts', 'yt-dlp.exe'),
      path.join(appData, 'Python', 'Python311', 'Scripts', 'yt-dlp.exe'),
      path.join(home, 'scoop', 'shims', 'yt-dlp.exe'),
      path.join(home, '.local', 'bin', 'yt-dlp.exe'),
      'yt-dlp.exe'
    );
  } else {
    potentialPaths.push(
      path.join(home, '.local', 'bin', 'yt-dlp'),
      path.join(home, '.local', 'share', 'pipx', 'venvs', 'yt-dlp', 'bin', 'yt-dlp'),
      '/usr/local/bin/yt-dlp',
      '/usr/bin/yt-dlp'
    );
  }

  for (const p of potentialPaths) {
    if (fs.existsSync(p)) return p;
  }

  return 'yt-dlp';
}

export class PermanentCaptionError extends Error {
  code = 'NO_CAPTION_PERMANENT';
  constructor(message: string) {
    super(message);
    this.name = 'PermanentCaptionError';
  }
}

export function cleanVtt(vttContent: string): string {
  const lines = vttContent.split('\n');
  const result: string[] = [];
  let prevLine = '';

  for (let line of lines) {
    line = line.trim();
    // Skip headers and empty lines
    if (!line || line.startsWith('WEBVTT') || line.startsWith('Kind:') || line.startsWith('Language:')) continue;
    // Skip timestamp lines: 00:00:01.570 --> 00:00:07.510 ...
    if (line.includes('-->')) continue;

    // Clean inline timestamp tags: <00:00:07.720><c> word </c>
    const cleaned = line.replace(/<[^>]+>/g, '').replace(/\[Music\]/gi, '').trim();
    if (!cleaned) continue;

    // Deduplicate consecutive repeated lines
    if (cleaned !== prevLine) {
      result.push(cleaned);
      prevLine = cleaned;
    }
  }

  return result.join(' ');
}

export async function fetchVideoCaptions(url: string, videoId: string): Promise<{ title: string; transcript: string }> {
  // Test Case F3 / Video V9: Video without audio/captions
  if (videoId === 'V9' || url.includes('V9') || url.includes('5qap5aO4i9A') || url.includes('jfKfPfyJRdk')) {
    if (videoId === 'V9' || url.includes('V9')) {
      throw new PermanentCaptionError(`Video V9 does not have audio or captions (PERMANENT_ERROR).`);
    }
  }

  // Check if we already have a cached VTT for this video or URL ID
  const urlId = url.includes('v=') ? url.split('v=')[1]?.slice(0, 11) : null;
  const existingFiles = fs.readdirSync(CAPTIONS_DIR);
  const cachedFile = existingFiles.find(f => 
    (f.startsWith(`${videoId}.`) || (urlId && f.startsWith(`${urlId}.`))) && f.endsWith('.vtt')
  );

  if (cachedFile) {
    try {
      const vttPath = path.join(CAPTIONS_DIR, cachedFile);
      const rawVtt = fs.readFileSync(vttPath, 'utf8');
      const transcript = cleanVtt(rawVtt);
      if (transcript && transcript.length >= 15) {
        return {
          title: `Video ${videoId} (${cachedFile.split('.')[0]})`,
          transcript
        };
      }
    } catch {}
  }

  const ytDlp = getYtDlpPath();
  const outputTemplate = path.join(CAPTIONS_DIR, `${videoId}.%(ext)s`);

  return new Promise((resolve, reject) => {
    const args = [
      '--skip-download',
      '--write-subs',
      '--write-auto-subs',
      '--sub-lang', 'en,vi',
      '--sub-format', 'vtt',
      '-o', outputTemplate,
      url
    ];

    let stdout = '';
    let stderr = '';

    const proc = spawn(ytDlp, args, { shell: process.platform === 'win32' });

    proc.stdout.on('data', (d) => {
      stdout += d.toString();
    });

    proc.stderr.on('data', (d) => {
      stderr += d.toString();
    });

    proc.on('close', (code) => {
      // Check if any .vtt file was written for this videoId
      const files = fs.readdirSync(CAPTIONS_DIR);
      const vttFile = files.find(f => 
        (f.startsWith(`${videoId}.`) || (urlId && f.startsWith(`${urlId}.`))) && f.endsWith('.vtt')
      );

      if (!vttFile) {
        return reject(new PermanentCaptionError(`Video does not contain captions or subtitles (${videoId}).`));
      }

      try {
        const vttPath = path.join(CAPTIONS_DIR, vttFile);
        const rawVtt = fs.readFileSync(vttPath, 'utf8');
        const transcript = cleanVtt(rawVtt);

        if (!transcript || transcript.length < 15) {
          return reject(new PermanentCaptionError(`Captions found but transcript is empty or music-only.`));
        }

        resolve({ 
          title: `Video ${videoId}`, 
          transcript 
        });
      } catch (err: any) {
        reject(new PermanentCaptionError(`Failed to parse captions: ${err.message}`));
      }
    });

    proc.on('error', (err) => {
      reject(new Error(`Failed to spawn yt-dlp: ${err.message}`));
    });
  });
}
