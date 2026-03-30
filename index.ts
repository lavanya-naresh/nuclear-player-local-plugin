import type { NuclearPluginAPI, Track } from '@nuclearplayer/plugin-sdk';
import { scanMusicFolder, parseMetadata, toFileUrl, SUPPORTED_EXTENSIONS } from './utils';

const CATEGORY = 'Local Music';

// ─── Subscriptions cleanup refs ───────────────────────────────────────────────
let _unsubscribeQueue: (() => void) | null = null;

// ─── Plugin lifecycle ─────────────────────────────────────────────────────────

module.exports = {

    async onLoad(api: NuclearPluginAPI) {
        await api.Settings.register([
            {
                id: 'musicFolder',
                title: 'Music folder path',
                category: CATEGORY,
                description: 'Absolute path to your local music folder (e.g. C:\\Users\\You\\Music)',
                kind: 'string',
                default: 'C:\\Users\\' + (process.env.USERNAME ?? 'User') + '\\Music',
            },
            {
                id: 'autoScan',
                title: 'Auto-scan on startup',
                category: CATEGORY,
                description: 'Automatically scan the music folder when Nuclear starts',
                kind: 'boolean',
                default: true,
            },
            {
                id: 'recursive',
                title: 'Scan subfolders',
                category: CATEGORY,
                description: 'Include all subfolders when scanning',
                kind: 'boolean',
                default: true,
            },
            {
                id: 'supportedFormats',
                title: 'Supported formats',
                category: CATEGORY,
                description: `Read-only: ${SUPPORTED_EXTENSIONS.join(', ')}`,
                kind: 'string',
                default: SUPPORTED_EXTENSIONS.join(', '),
            },
        ]);
    },

    async onEnable(api: NuclearPluginAPI) {
        const autoScan = await api.Settings.get('autoScan');

        if (autoScan) {
            await runScan(api);
        }

        // Re-scan whenever the folder path setting changes
        _unsubscribeQueue = api.Settings.subscribe('musicFolder', async () => {
            await runScan(api);
        });

        api.Logger.info('[LocalMusic] Plugin enabled.');
    },

    async onDisable(_api: NuclearPluginAPI) {
        if (_unsubscribeQueue) {
            _unsubscribeQueue();
            _unsubscribeQueue = null;
        }
    },

    async onUnload(_api: NuclearPluginAPI) {
        // nothing to tear down
    },
};

// ─── Core scan + queue logic ──────────────────────────────────────────────────

async function runScan(api: NuclearPluginAPI): Promise<void> {
    const folder: string = await api.Settings.get('musicFolder');
    const recursive: boolean = await api.Settings.get('recursive');

    if (!folder) {
        api.Logger.warn('[LocalMusic] No music folder configured.');
        return;
    }

    api.Logger.info(`[LocalMusic] Scanning: ${folder} (recursive=${recursive})`);

    let files: string[];
    try {
        files = await scanMusicFolder(folder, recursive);
    } catch (err: any) {
        api.Logger.error(`[LocalMusic] Scan failed: ${err?.message ?? err}`);
        return;
    }

    if (files.length === 0) {
        api.Logger.warn('[LocalMusic] No supported audio files found.');
        return;
    }

    api.Logger.info(`[LocalMusic] Found ${files.length} file(s). Parsing metadata...`);

    const tracks: Track[] = [];

    for (const filePath of files) {
        try {
            const meta = await parseMetadata(filePath);
            const fileUrl = toFileUrl(filePath);

            const track: Track = {
                // Required fields
                title: meta.title ?? baseName(filePath),
                artist: meta.artist ?? 'Unknown Artist',

                // Optional but useful
                album: meta.album,
                duration: meta.duration,
                thumbnail: meta.thumbnail,

                // The stream is a direct file:// URL — no online lookup needed
                stream: {
                    url: fileUrl,
                    protocol: 'file',
                    mimeType: mimeFromPath(filePath),
                },
            };

            tracks.push(track);
        } catch (err: any) {
            api.Logger.warn(`[LocalMusic] Skipping ${filePath}: ${err?.message ?? err}`);
        }
    }

    if (tracks.length === 0) {
        api.Logger.warn('[LocalMusic] No tracks could be parsed.');
        return;
    }

    // Clear any previously scanned local tracks and reload
    await api.Queue.clearQueue();
    await api.Queue.addToQueue(tracks);

    api.Logger.info(`[LocalMusic] Added ${tracks.length} track(s) to the queue.`);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function baseName(filePath: string): string {
    // Works for both \ and / separators
    const parts = filePath.replace(/\\/g, '/').split('/');
    const fileName = parts[parts.length - 1] ?? filePath;
    // Strip extension
    return fileName.replace(/\.[^.]+$/, '');
}

function mimeFromPath(filePath: string): string {
    const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
    const map: Record<string, string> = {
        mp3: 'audio/mpeg',
        flac: 'audio/flac',
        wav: 'audio/wav',
        ogg: 'audio/ogg',
        m4a: 'audio/mp4',
        aac: 'audio/aac',
        opus: 'audio/opus',
        wma: 'audio/x-ms-wma',
        aiff: 'audio/aiff',
        aif: 'audio/aiff',
    };
    return map[ext] ?? 'audio/*';
}