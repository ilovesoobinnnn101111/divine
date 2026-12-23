import { SlashCommandBuilder, MessageFlags, EmbedBuilder } from 'discord.js';
import { readRecords, withRecordLock } from '../../services/farm/records.js';
import { farmConfig, memberHasFarmRole } from '../../services/farm/config.js';

const promoterRoles = () => farmConfig.roles.promoter;
const validUrl = value => {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol); }
  catch { return false; }
};

const FLOWER = '<:pinkflower:1582469744265658591>';
const BOW = '<:pinkbow:1582470358739587174>';
const BOUQUET = '<:pinkbouquet:1582470393304846357>';
const SPARKLE = '<:pinkexclamation:1582470319451541504>';

export default {
  data: new SlashCommandBuilder().setName('link').setDescription('Link a social media account to your promoter profile')
    .addStringOption(option => option.setName('platform').setDescription('Social media platform').setRequired(true).addChoices(
      { name: 'TikTok', value: 'TikTok' }, { name: 'YouTube', value: 'YouTube' },
      { name: 'Instagram', value: 'Instagram' }, { name: 'Twitter/X', value: 'Twitter' },
      { name: 'Twitch', value: 'Twitch' }, { name: 'Facebook', value: 'Facebook' },
      { name: 'Snapchat', value: 'Snapchat' }, { name: 'Discord', value: 'Discord' },
      { name: 'Other', value: 'Other' }))
    .addStringOption(option => option.setName('url').setDescription('Your public profile URL').setRequired(true).setMaxLength(300)),
  async execute(interaction, guildConfig, client) {
    if (!interaction.inGuild() || (process.env.TEST_GUILD_ID && interaction.guildId !== process.env.TEST_GUILD_ID)) {
      return interaction.reply({ content: 'This command is only available in the test server.', flags: MessageFlags.Ephemeral });
    }
    if (!memberHasFarmRole(interaction.member, promoterRoles())) {
      return interaction.reply({ content: 'Promoter role required.', flags: MessageFlags.Ephemeral });
    }
    const platform = interaction.options.getString('platform', true);
    const url = interaction.options.getString('url', true);
    if (!validUrl(url)) return interaction.reply({ content: 'Enter a valid http(s) profile URL.', flags: MessageFlags.Ephemeral });
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (!client.db?.isAvailable?.()) return interaction.editReply('PostgreSQL is unavailable. Please try again later.');
    const guildId = interaction.guildId;
    const key = `${farmConfig.databasePrefix}${guildId}:promoterLinks`;
    let ownLinks;
    await withRecordLock(client, guildId, 'promoterLinks', async () => {
      const all = await readRecords(client, guildId, 'promoterLinks');
      const filtered = all.filter(link => !(link?.promoterId === interaction.user.id && String(link.platform).toLowerCase() === platform.toLowerCase()));
      filtered.push({ promoterId: interaction.user.id, platform, url, updatedAt: Date.now() });
      await client.db.set(key, filtered);
      ownLinks = filtered.filter(link => link?.promoterId === interaction.user.id);
    });
    const accountLines = ownLinks.slice(0, 12).map(link =>
      `${BOW} **${link.platform}**  ·  [Open profile ↗](${link.url})`
    ).join('\n').slice(0, 1024);
    const embed = new EmbedBuilder()
      .setColor(0xFFFFFF)
      .setAuthor({ name: 'DIVINE ୨୧ PROMOTER PROFILE', iconURL: interaction.user.displayAvatarURL() })
      .setTitle(`${FLOWER}  Social account linked!`)
      .setDescription(`${SPARKLE} Your **${platform}** profile has been added to your promoter profile.\n\n${BOUQUET} Your socials are all together in one pretty little place.`)
      .setThumbnail(interaction.user.displayAvatarURL({ size: 256 }))
      .addFields({ name: `${BOW} YOUR CONNECTED ACCOUNTS`, value: accountLines || 'No linked accounts yet.' })
      .setFooter({ text: 'DIVINE  •  PROMOTER NETWORK' })
      .setTimestamp();
    return interaction.editReply({ embeds: [embed] });
  }
};
