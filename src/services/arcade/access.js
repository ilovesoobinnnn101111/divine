// Membership in any one of these roles is required; permissions and ownership do not bypass it.
export const COIN_ACCESS_ROLE_IDS = Object.freeze([
 '1571956072892342291',
 '1571956072896532673',
 '1571956072934154370',
 '1571956072942411897'
]);
export const COIN_ACCESS_DENIED = 'You do not have a role that allows access to Divine Coins games or balance.';
export function hasCoinAccess(interaction) {
 if (!interaction?.guildId) return false;
 const roles = interaction.member?.roles;
 if (Array.isArray(roles)) return COIN_ACCESS_ROLE_IDS.some(id => roles.includes(id));
 return COIN_ACCESS_ROLE_IDS.some(id => roles?.cache?.has(id) === true);
}
