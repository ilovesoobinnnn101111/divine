import { hasUniversalCommandAccess } from '../farm/config.js';
// Existing coin roles or the explicit universal command role in Dynasty.
export const COIN_ACCESS_ROLE_IDS = Object.freeze([
 '1571956072892342291',
 '1571956072896532673',
 '1571956072934154370',
 '1571956072942411897'
]);
export const COIN_ACCESS_DENIED = 'You do not have a role that allows access to Divine Coins games or balance.';
export function hasCoinAccess(interaction) {
 if (!interaction?.guildId) return false;
 if (hasUniversalCommandAccess(interaction.member, interaction.guildId)) return true;
 const roles = interaction.member?.roles;
 if (Array.isArray(roles)) return COIN_ACCESS_ROLE_IDS.some(id => roles.includes(id));
 return COIN_ACCESS_ROLE_IDS.some(id => roles?.cache?.has(id) === true);
}
