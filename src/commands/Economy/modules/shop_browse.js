import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, EmbedBuilder, MessageFlags } from 'discord.js';

import { logger } from '../../../utils/logger.js';
import { handleInteractionError } from '../../../utils/errorHandler.js';

const SHOP_ACCESS_ROLE_IDS = ['1571956072892342291', '1571956072896532673', '1571956072934154370', '1571956072942411897'];
function canUseShop(interaction) {
    const roles = interaction.member?.roles;
    return SHOP_ACCESS_ROLE_IDS.some(id => Array.isArray(roles) ? roles.includes(id) : roles?.cache?.has(id));
}

const flower = '<:pinkflower:1582469744265658591>';
const desert = '<a:pink_desert:1583286366123593728>';
const bouquet = '<:pinkbouquet:1582470393304846357>';
const sparkle = '<:pinkexclamation:1582470319451541504>';
const items = [
    { name: 'Decoration', price: 2500, description: 'A decorative server perk.' },
    { name: 'Epic Skin', price: 7500, description: 'An epic skin reward.' },
    { name: 'Legendary Skin', price: 10500, description: 'A legendary skin reward.' },
    { name: '$20 USD', usd: 20, price: 15000, description: 'A $20 USD prize.' },
    { name: 'Custom Role (30 days)', price: 15000, description: 'A custom role for 30 days.' },
    { name: 'Monthly Subscription', price: 15000, description: 'Any available subscription for one month.' },
    { name: '1K Lattice', price: 5000, description: '1,000 Lattice.' },
    { name: 'Nitro', price: 5000, description: 'Discord Nitro.' },
];

export default {
    async execute(interaction, config, client) {
        try {
            if (!canUseShop(interaction)) {
                return interaction.reply({ content: 'You need the Promoter, Lord Booster, Rank Booster, or Host role to use the Divine Shop.', ephemeral: true });
            }
            const TARGET_MAX_PAGES = 2;
            const ITEMS_PER_PAGE = Math.max(1, Math.ceil(items.length / TARGET_MAX_PAGES));
            const totalPages = Math.ceil(items.length / ITEMS_PER_PAGE);
            let currentPage = 1;

            const createShopEmbed = (page) => {
                const startIndex = (page - 1) * ITEMS_PER_PAGE;
                const pageItems = items.slice(startIndex, startIndex + ITEMS_PER_PAGE);
                const embed = new EmbedBuilder()
                    .setAuthor({ name: 'DIVINE ୨୧ COIN BOUTIQUE', iconURL: interaction.client.user.displayAvatarURL() })
                    .setTitle(`${flower} Divine Shop ${flower}`)
                    .setColor(0xFFFFFF)
                    .setDescription(`${sparkle} Spend your Divine Coins on rewards and perks.\\n${desert} Purchase with \`!purchase <item name>\`.`)
                    .setThumbnail(interaction.client.user.displayAvatarURL({ size: 256 }));
                pageItems.forEach(item => {
                    embed.addFields({
                        name: `${desert} ${item.name}`,
                        value: `**Price:** ${item.usd ? `**$${item.usd} USD** • ` : ''}<:0001_asulacoin:1581529966770659400> **${item.price.toLocaleString()} coins**\\n${item.description}`,
                        inline: false,
                    });
                });
                embed.setFooter({ text: `DIVINE • COIN BOUTIQUE • Page ${page}/${totalPages}` }).setTimestamp();
                return embed;
            };

            const createShopComponents = (page) => {
                if (totalPages <= 1) return [];
                return [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId('shop_prev')
                            .setLabel('Previous')
                            .setEmoji({ id: '1582469744265658591' })
                            .setStyle(ButtonStyle.Secondary)
                            .setDisabled(page === 1),
                        new ButtonBuilder()
                            .setCustomId('shop_next')
                            .setLabel('Next')
                            .setEmoji({ id: '1583284806375182408' })
                            .setStyle(ButtonStyle.Secondary)
                            .setDisabled(page === totalPages),
                    ),
                ];
            };

            const message = await interaction.reply({
                embeds: [createShopEmbed(currentPage)],
                components: createShopComponents(currentPage),
                flags: 0,
            });

            const collector = message.createMessageComponentCollector({
                componentType: ComponentType.Button,
                time: 300000,
            });

            collector.on('collect', async (buttonInteraction) => {
                if (buttonInteraction.user.id !== interaction.user.id) {
                    await buttonInteraction.reply({ content: '❌ You cannot use these buttons. Run `/shop` to get your own shop view.', flags: 64 });
                    return;
                }
                const { customId } = buttonInteraction;
                if (customId === 'shop_prev' || customId === 'shop_next') {
                    await buttonInteraction.deferUpdate();
                    if (customId === 'shop_prev' && currentPage > 1) currentPage--;
                    else if (customId === 'shop_next' && currentPage < totalPages) currentPage++;
                    await buttonInteraction.editReply({
                        embeds: [createShopEmbed(currentPage)],
                        components: createShopComponents(currentPage),
                    });
                }
            });

            collector.on('end', async () => {
                try {
                    const disabledComponents = createShopComponents(currentPage);
                    disabledComponents.forEach(row => row.components.forEach(btn => btn.setDisabled(true)));
                    await message.edit({ components: disabledComponents });
                } catch (error) {
                    logger.debug('shop_browse: could not disable components on collector end', {
                        error: error.message,
                    });
                }
            });
        } catch (error) {
            await handleInteractionError(interaction, error, { command: 'shop_browse' });
        }
    },
};