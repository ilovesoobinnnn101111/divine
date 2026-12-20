// User-facing music shortcuts and URL validation, independent of Discord/Lavalink.
export function parseMusicShortcut(content, configuredPrefix) {
    const prefix = content?.startsWith('.') ? '.' : configuredPrefix;
    if (!prefix || !content?.startsWith(prefix)) return null;
    const match = content.slice(prefix.length).trim().match(/^(p|play|volume|skip)(?=\s|$)([\s\S]*)$/i);
    if (!match) return null;
    const command = match[1].toLowerCase();
    const input = match[2].trim();
    if (command === 'p' && /^shuffle$/i.test(input)) {
        return { commandName: 'music', args: ['shuffle'], prefix };
    }
    if (command === 'p' || command === 'play') {
        // Preserve song names, apostrophes and spaces as one string option.
        const query = stripOuterQuotes(input);
        return { commandName: 'play', args: query ? [query] : [], prefix };
    }
    return { commandName: 'music', args: input ? [command, input] : [command], prefix };
}

function stripOuterQuotes(value) {
    return value.length > 1 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]
        ? value.slice(1, -1).trim()
        : value;
}

const TRACK_HOSTS = new Set([
    'youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be',
    'soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com', 'on.soundcloud.com',
    'open.spotify.com', 'music.apple.com', 'www.deezer.com', 'deezer.com',
]);

function isMusicHost(host) {
    return TRACK_HOSTS.has(host) || host.endsWith('.bandcamp.com') || host === 'bandcamp.com';
}

export function normalizeMusicQuery(input) {
    let query = stripOuterQuotes(String(input ?? '').trim());
    if (!query) throw new Error('Enter a song name or a supported music link.');
    if (query.startsWith('<') && query.endsWith('>')) query = query.slice(1, -1).trim();

    const bareHost = query.split(/[/?#]/, 1)[0].toLowerCase();
    const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(query);
    if (!hasScheme && isMusicHost(bareHost)) query = 'https://' + query;
    else if (!hasScheme && !/^(?:file|data|ftp|javascript):/i.test(query)) return query;

    let url;
    try { url = new URL(query); } catch { throw new Error('Enter a valid music link.'); }
    if (!['https:', 'http:'].includes(url.protocol) || !isMusicHost(url.hostname.toLowerCase()) ||
        url.username || url.password || url.port) {
        throw new Error('Use a YouTube, SoundCloud, Spotify, Bandcamp, Apple Music or Deezer link, or search by song name.');
    }
    // Do not follow open redirect paths on YouTube as if they were music.
    if (url.hostname.endsWith('youtube.com') && !/^\/(?:watch|playlist|shorts\/[^/]+|live\/[^/]+|embed\/[^/]+)\/?$/.test(url.pathname)) {
        throw new Error('Use a YouTube video or playlist link.');
    }
    url.protocol = 'https:';
    return url.toString();
}

export function parseVolumeLevel(input) {
    const value = String(input ?? '').trim();
    if (!/^\d{1,3}$/.test(value) || Number(value) > 100) {
        throw new Error('Volume must be a whole number from 0 to 100.');
    }
    return Number(value);
}
