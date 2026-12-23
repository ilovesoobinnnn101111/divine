import { SlashCommandBuilder, MessageFlags, EmbedBuilder } from 'discord.js';
import { appendRecord } from '../../services/farm/records.js';
import { memberHasFarmCommandRole, farmConfig } from '../../services/farm/config.js';

const roleIds = () => farmConfig.roles.promoter;
const validUrl = value => {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol); } catch { return false; }
};

const FLOWER = '<:pinkflower:1582469744265658591>';
const BOW = '<:pinkbow:1582470358739587174>';
const BOUQUET = '<:pinkbouquet:1582470393304846357>';
const SPARKLE = '<:pinkexclamation:1582470319451541504>';

export default {
  data: new SlashCommandBuilder().setName('promoterlog').setDescription('Log a social media promotion (promoters only)')
    .addStringOption(o => o.setName('videolink').setDescription('Link to the promoted video').setRequired(true).setMaxLength(200))
    .addStringOption(o => o.setName('platform').setDescription('Social media platform').setRequired(true).addChoices(
      { name: 'TikTok', value: 'TikTok' }, { name: 'YouTube', value: 'YouTube' },
      { name: 'Instagram', value: 'Instagram' }, { name: 'Twitter/X', value: 'Twitter' },
      { name: 'Twitch', value: 'Twitch' }, { name: 'Facebook', value: 'Facebook' },
      { name: 'Discord', value: 'Discord' }, { name: 'Other', value: 'Other' }))
    .addIntegerOption(o => o.setName('viewstoday').setDescription('Views today').setRequired(true).setMinValue(0).setMaxValue(99999999))
    .addIntegerOption(o => o.setName('totalviews').setDescription('Total views').setRequired(true).setMinValue(0).setMaxValue(999999999)),
  async execute(interaction, guildConfig, client) {
    if (!interaction.inGuild() || (process.env.TEST_GUILD_ID && interaction.guildId !== process.env.TEST_GUILD_ID)) {
      return interaction.reply({ content: 'This command is only available in the configured test server.', flags: MessageFlags.Ephemeral });
    }
    if (!memberHasFarmCommandRole(interaction.member, roleIds())) {
      return interaction.reply({ content: 'Promoter role required.', flags: MessageFlags.Ephemeral });
    }
    const channelId = process.env.PROMOTER_LOG_CHANNEL_ID?.trim();
    if (!channelId) return interaction.reply({ content: 'PROMOTER_LOG_CHANNEL_ID is not configured.', flags: MessageFlags.Ephemeral });
    if (interaction.channelId !== channelId) return interaction.reply({ content: `Use this command in <#${channelId}>.`, flags: MessageFlags.Ephemeral });
    const videoLink = interaction.options.getString('videolink', true);
    if (!validUrl(videoLink)) return interaction.reply({ content: 'Provide a valid http(s) video link.', flags: MessageFlags.Ephemeral });
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const record = {
      id: `PROMO-${interaction.id}`, promoterId: interaction.user.id, date: Date.now(),
      videoLink, platform: interaction.options.getString('platform', true),
      viewsToday: interaction.options.getInteger('viewstoday', true),
      totalViews: interaction.options.getInteger('totalviews', true)
    };
    await appendRecord(client, interaction.guildId, 'promoterLogs', record);
    const embed = new EmbedBuilder()
      .setColor(0xFFFFFF)
      .setAuthor({ name: 'DIVINE ୨୧ PROMOTION DIARY', iconURL: interaction.user.displayAvatarURL() })
      .setTitle(`${FLOWER}  Promotion successfully logged`)
      .setDescription(`${SPARKLE} A new promotion has been added to the promoter activity log.\n${BOW} Thank you for helping our community grow!`)
      .setThumbnail(interaction.user.displayAvatarURL({ size: 256 }))
      .addFields(
        { name: `${BOUQUET} Promoter`, value: `<@${record.promoterId}>`, inline: true },
        { name: `${BOW} Platform`, value: record.platform, inline: true },
        { name: `${FLOWER} Views today`, value: `**${record.viewsToday.toLocaleString()}**`, inline: true },
        { name: `${FLOWER} Total views`, value: `**${record.totalViews.toLocaleString()}**`, inline: true },
        { name: `${SPARKLE} Featured video`, value: `[♡ Watch promotion](${record.videoLink})` }
      )
      .setFooter({ text: 'DIVINE  •  PROMOTER NETWORK' })
      .setTimestamp(record.date);
    try { await interaction.channel.send({ embeds: [embed], allowedMentions: { parse: [] } }); }
    catch { return interaction.editReply('Promotion saved in PostgreSQL, but the public log message could not be posted.'); }
    return interaction.editReply(`${FLOWER} Your promotion has been added to the log!`);
  }
};
