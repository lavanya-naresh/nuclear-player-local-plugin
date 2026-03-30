/**
 * utils.ts
 *
 * File-system helpers for the Local Music plugin.
 *
 * These are pure Node.js / built-in operations — no extra npm packages required.
 * Optional: if you want rich ID3 / FLAC tag support, install `music-metadata`:
 *   npm install music-metadata
 * and un-comment the relevant block below.
 */

import * as fs from 'fs';
import * as path from 'path';

// ─── Supported audio formats ──────────────────────────────────────────────────

export const SUPPORTED_EXTENSIONS: string[] = [
    'mp3', 'flac', 'wav', 'ogg', 'm4a', 'aac', 'opus', 'wma', 'aiff', 'aif',
];

// ─── Directory scanner ────────────────────────────────────────────────────────

/**
 * Recursively (or not) lists all audio files under `folder`.
 * Returns absolute Windows paths.
 */
export async function scanMusicFolder(
    folder: string,
    recursive: boolean,
): Promise<string[]> {
    const results: string[] = [];
    await walk(folder, recursive, results);
    return results;
}

async function walk(dir: string, recursive: boolean, acc: string[]): Promise<void> {
    let entries: fs.Dirent[];
    try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
        return; // Skip unreadable directories silently
    }

    for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory() && recursive) {
            await walk(full, recursive, acc);
        } else if (entry.isFile()) {
            const ext = path.extname(entry.name).slice(1).toLowerCase();
            if (SUPPORTED_EXTENSIONS.includes(ext)) {
                acc.push(full);
            }
        }
    }
}

// ─── Metadata parsing ─────────────────────────────────────────────────────────

export interface TrackMeta {
    title?: string;
    artist?: string;
    album?: string;
    duration?: number;  // seconds
    thumbnail?: string;  // base64 data URL or remote URL
}

/**
 * Parse metadata from an audio file.
 *
 * Strategy A (default, zero-deps): extract only from the filename.
 * Strategy B (recommended): use `music-metadata` for full ID3/FLAC/Vorbis support.
 *   To enable: npm install music-metadata  then swap the implementation below.
 */
export async function parseMetadata(filePath: string): Promise<TrackMeta> {
    // ── Strategy B: music-metadata (uncomment after npm install music-metadata) ──
    //
    // try {
    //   const mm = await import('music-metadata');
    //   const info = await mm.parseFile(filePath, { duration: true });
    //   const c = info.common;
    //   let thumbnail: string | undefined;
    //   if (c.picture && c.picture.length > 0) {
    //     const pic = c.picture[0];
    //     thumbnail = `data:${pic.format};base64,${Buffer.from(pic.data).toString('base64')}`;
    //   }
    //   return {
    //     title:    c.title,
    //     artist:   c.artist ?? (c.artists ? c.artists.join(', ') : undefined),
    //     album:    c.album,
    //     duration: info.format.duration,
    //     thumbnail,
    //   };
    // } catch {
    //   // Fall through to filename-based extraction
    // }

    // ── Strategy A: filename heuristic ───────────────────────────────────────────
    return parseFromFilename(filePath);
}

/**
 * Best-effort metadata from the filename alone.
 * Handles patterns like:
 *   "Artist - Title.mp3"
 *   "01 Title.mp3"
 *   "01 Artist - Title.mp3"
 */
function parseFromFilename(filePath: string): TrackMeta {
    const base = path.basename(filePath, path.extname(filePath));

    // Strip leading track number: "01 " or "01. " or "01 - "
    const stripped = base.replace(/^\d+[\s.\-]+/, '').trim();

    // Try "Artist - Title" split
    const dashIdx = stripped.indexOf(' - ');
    if (dashIdx !== -1) {
        return {
            artist: stripped.slice(0, dashIdx).trim() || undefined,
            title: stripped.slice(dashIdx + 3).trim() || undefined,
        };
    }

    return { title: stripped || base };
}

// ─── File URL conversion ──────────────────────────────────────────────────────

/**
 * Converts an absolute Windows path to a file:// URL.
 * e.g.  C:\Music\song.mp3  →  file:///C:/Music/song.mp3
 */
export function toFileUrl(filePath: string): string {
    // Normalise backslashes → forward slashes
    const normalised = filePath.replace(/\\/g, '/');
    // Ensure leading slash for absolute paths like C:/...
    const prefixed = normalised.startsWith('/') ? normalised : '/' + normalised;
    return 'file://' + prefixed;
}