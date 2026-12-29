import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request, Response } from 'express';
import { ENV } from '../../config/env';

export type MediaKind = 'audio' | 'visual';

const SAFE_FILENAME_RE = /^[a-f0-9]{16,64}\.(wav|mp3|png|jpg|jpeg|webp)$/i;

const MIME_BY_EXT: Record<string, string> = {
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

function resolveDir(kind: MediaKind): string {
  const configured = kind === 'audio' ? ENV.audioStorageDir : ENV.imageStorageDir;
  const resolved = path.resolve(process.cwd(), configured);
  if (!fs.existsSync(resolved)) {
    fs.mkdirSync(resolved, { recursive: true });
  }
  return resolved;
}

export function detectMagicMime(buffer: Buffer): { mime: string; ext: string } | null {
  if (!buffer || buffer.length < 12) return null;

  // WAV: RIFF....WAVE
  if (buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WAVE') {
    return { mime: 'audio/wav', ext: '.wav' };
  }
  // MP3: ID3 or MPEG frame sync 0xFF 0xFB / 0xF3 / 0xF2
  if (
    buffer.slice(0, 3).toString('ascii') === 'ID3' ||
    (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)
  ) {
    return { mime: 'audio/mpeg', ext: '.mp3' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { mime: 'image/png', ext: '.png' };
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  // WebP: RIFF....WEBP
  if (buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP') {
    return { mime: 'image/webp', ext: '.webp' };
  }
  return null;
}

export interface StoredMediaAsset {
  fileName: string;
  publicUrl: string;
  byteSize: number;
  sha256: string;
  mimeType: string;
  cached: boolean;
}

export class MediaStorageService {
  public static getDir(kind: MediaKind): string {
    return resolveDir(kind);
  }

  public static computeKeyHash(parts: Array<string | number | boolean | undefined | null>): string {
    return crypto
      .createHash('sha256')
      .update(parts.map((p) => String(p ?? '')).join('|'))
      .digest('hex')
      .slice(0, 32);
  }

  public static findCachedByKey(kind: MediaKind, keyHash: string, ext: '.wav' | '.mp3' | '.png' | '.jpg' | '.webp'): StoredMediaAsset | null {
    const fileName = `${keyHash}${ext}`;
    if (!SAFE_FILENAME_RE.test(fileName)) return null;
    const fullPath = path.join(resolveDir(kind), fileName);
    if (!fs.existsSync(fullPath)) return null;
    const stat = fs.statSync(fullPath);
    if (!stat.isFile() || stat.size < 64) return null;
    const buf = fs.readFileSync(fullPath);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const prefix = kind === 'audio' ? '/api/v1/audio-assets' : '/api/v1/visual-assets';
    return {
      fileName,
      publicUrl: `${prefix}/${fileName}`,
      byteSize: stat.size,
      sha256,
      mimeType: MIME_BY_EXT[ext] || 'application/octet-stream',
      cached: true,
    };
  }

  public static saveBuffer(
    kind: MediaKind,
    buffer: Buffer,
    keyHash?: string
  ): StoredMediaAsset {
    if (!buffer || buffer.length < 64) {
      throw new Error('Refusing to store empty or corrupt media buffer.');
    }
    if (buffer.length > ENV.mediaMaxFileBytes) {
      throw new Error(`Media file exceeds maximum allowed size (${ENV.mediaMaxFileBytes} bytes).`);
    }
    const detected = detectMagicMime(buffer);
    if (!detected) {
      throw new Error('Unsupported or invalid media file signature.');
    }
    if (kind === 'audio' && !detected.mime.startsWith('audio/')) {
      throw new Error(`Expected audio media signature, got ${detected.mime}.`);
    }
    if (kind === 'visual' && !detected.mime.startsWith('image/')) {
      throw new Error(`Expected image media signature, got ${detected.mime}.`);
    }

    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const safeKey = keyHash && /^[a-f0-9]{16,64}$/i.test(keyHash) ? keyHash.toLowerCase() : sha256.slice(0, 32);
    const fileName = `${safeKey}${detected.ext}`;
    const dir = resolveDir(kind);
    const fullPath = path.join(dir, fileName);

    // Path traversal guard
    if (path.dirname(path.resolve(fullPath)) !== path.resolve(dir)) {
      throw new Error('Invalid storage path.');
    }

    const existed = fs.existsSync(fullPath);
    if (!existed) {
      fs.writeFileSync(fullPath, buffer);
    }

    const prefix = kind === 'audio' ? '/api/v1/audio-assets' : '/api/v1/visual-assets';
    return {
      fileName,
      publicUrl: `${prefix}/${fileName}`,
      byteSize: buffer.length,
      sha256,
      mimeType: detected.mime,
      cached: existed,
    };
  }

  /**
   * Express handler supporting GET/HEAD and HTTP Range (206 Partial Content) for smooth audio seeking.
   */
  public static serveAsset(kind: MediaKind) {
    return (req: Request, res: Response) => {
      const fileName = String(req.params.fileName || '');
      if (!SAFE_FILENAME_RE.test(fileName)) {
        res.status(400).json({ success: false, error: 'Invalid media asset filename.' });
        return;
      }

      const dir = resolveDir(kind);
      const fullPath = path.resolve(dir, fileName);
      if (path.dirname(fullPath) !== path.resolve(dir) || !fs.existsSync(fullPath)) {
        res.status(404).json({ success: false, error: 'Media asset not found.' });
        return;
      }

      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) {
        res.status(404).json({ success: false, error: 'Media asset not found.' });
        return;
      }

      const ext = path.extname(fileName).toLowerCase();
      const mimeType = MIME_BY_EXT[ext] || 'application/octet-stream';

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

      if (req.method === 'HEAD') {
        res.setHeader('Content-Length', stat.size);
        res.status(200).end();
        return;
      }

      const rangeHeader = req.headers.range;
      if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
        const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
        const start = startStr ? parseInt(startStr, 10) : 0;
        const end = endStr ? Math.min(parseInt(endStr, 10), stat.size - 1) : stat.size - 1;
        if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= stat.size) {
          res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
          return;
        }
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
        res.setHeader('Content-Length', end - start + 1);
        fs.createReadStream(fullPath, { start, end }).pipe(res);
        return;
      }

      res.setHeader('Content-Length', stat.size);
      fs.createReadStream(fullPath).pipe(res);
    };
  }
}
