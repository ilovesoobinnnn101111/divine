import { escapeMarkdown } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';

export const BAN_DELETE_DAYS = 7;
export const BAN_DELETE_SECONDS = BAN_DELETE_DAYS * 86400;

export function buildBanNotice(guildName, reason = 'No reason provided', deleteDays = BAN_DELETE_DAYS) {
    const description = [
        `You are being permanently banned from **${escapeMarkdown(String(guildName || 'this server'))}**.`,
        '',
        `**Reason:** ${escapeMarkdown(String(reason))}`,
        '**Duration:** Permanent',
        ...(deleteDays ? [`**Message history:** Your messages from the previous ${deleteDays} ${deleteDays === 1 ? 'day' : 'days'} will be removed from the server.`] : []),
    ].join('\n');
    return createEmbed({ title: 'Ban Notice', description, color: '#FFFFFF' });
}

export async function sendBanNotice(user, guildName, reason, deleteDays) {
    if (user.bot || typeof user.send !== 'function') return false;
    try {
        await user.send({ embeds: [buildBanNotice(guildName, reason, deleteDays)], allowedMentions: { parse: [] } });
        return true;
    } catch {
        // DMs may be disabled; this must never stop a valid ban.
        return false;
    }
}
