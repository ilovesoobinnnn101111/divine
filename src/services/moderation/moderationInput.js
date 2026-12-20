import { TitanBotError, ErrorTypes } from '../../utils/errorHandler.js';

const MODERATION_SHORTCUTS = /^(ban|warn|kick|timeout)(?=\s|$)([\s\S]*)$/i;
export const MAX_TIMEOUT_MINUTES = 28 * 24 * 60;

function stripOuterQuotes(value) {
    return value.length > 1 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]
        ? value.slice(1, -1).trim()
        : value;
}

export function parseModerationShortcut(content, configuredPrefix) {
    const prefix = content?.startsWith('.') ? '.' : configuredPrefix;
    if (!prefix || !content?.startsWith(prefix)) return null;
    const match = content.slice(prefix.length).trim().match(MODERATION_SHORTCUTS);
    if (!match) return null;
    const commandName = match[1].toLowerCase();
    let rest = match[2].trim();
    const args = [];
    const take = () => {
        const token = rest.match(/^\S+/)?.[0];
        if (token) {
            args.push(token);
            rest = rest.slice(token.length).trim();
        }
    };
    take(); // user mention or raw ID
    if (commandName === 'timeout') take(); // duration
    const reason = stripOuterQuotes(rest);
    if (reason) args.push(reason);
    return { commandName, args, prefix };
}

export function parseModerationUserId(value) {
    const match = String(value || '').trim().match(/^(?:<@!?(\d{17,20})>|(\d{17,20}))$/);
    if (!match) throw new TitanBotError('Invalid user', ErrorTypes.USER_INPUT, 'Mention a member or provide their Discord user ID.');
    return match[1] || match[2];
}

export function parseTimeoutMinutes(value) {
    const match = String(value ?? '').trim().match(/^(\d+)\s*([mhdw])?$/i);
    const multiplier = {m:1,h:60,d:1440,w:10080};
    const minutes = match ? Number(match[1]) * multiplier[(match[2] || 'm').toLowerCase()] : NaN;
    if (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > MAX_TIMEOUT_MINUTES) {
        throw new TitanBotError('Invalid timeout duration', ErrorTypes.USER_INPUT, 'Use a duration from 1 minute to 28 days, such as 10m, 1h, 1d or 1w.');
    }
    return minutes;
}

export function getModerationReason(interaction, fallback = null) {
    const reason = interaction.options.getString('reason')?.trim() || fallback;
    if (reason && reason.length > 512) {
        throw new TitanBotError('Reason too long', ErrorTypes.USER_INPUT, 'The moderation reason must be 512 characters or fewer.');
    }
    return reason;
}

// Only Discord's Unknown Member response proves absence. Do not skip hierarchy
// checks merely because a member lookup encountered a transient API error.
export async function fetchModerationMember(guild, id) {
    try {
        return await guild.members.fetch(id);
    } catch (error) {
        if (Number(error?.code) === 10007) return null;
        throw new TitanBotError('Member lookup failed', ErrorTypes.DISCORD_API, 'Could not verify the member in this server. Please try again.');
    }
}

export async function resolveModerationTarget(interaction, client, { requireMember = true } = {}) {
    if (!interaction._isPrefixCommand) {
        return { user: interaction.options.getUser('target'), member: interaction.options.getMember('target') };
    }
    const id = parseModerationUserId(interaction.options.getString('target'));
    const member = await fetchModerationMember(interaction.guild, id);
    if (member) return { user: member.user, member };
    if (requireMember) throw new TitanBotError('Target not found', ErrorTypes.USER_INPUT, 'That user is not currently in this server.');
    try {
        return { user: await client.users.fetch(id), member: null };
    } catch {
        throw new TitanBotError('User lookup failed', ErrorTypes.USER_INPUT, 'Could not find that Discord user. Check the user ID and try again.');
    }
}
