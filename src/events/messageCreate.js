import { isRoleStyleCommand, handleRoleStyleMessage } from '../services/moderation/roleStyles.js';
import { handleAntiRaid } from '../services/moderation/antiRaid.js';
import { parseMusicShortcut } from '../services/music/musicInput.js';
import { parseModerationShortcut } from '../services/moderation/moderationInput.js';
import { handleTimezoneMessage } from '../services/farm/timezones.js';
import { Events, EmbedBuilder } from 'discord.js';
import { walletTransaction } from '../services/arcade/store.js';
import { logger } from '../utils/logger.js';
import { parsePrefixCommand } from '../utils/prefixParser.js';
import { supportsPrefixExecution, executePrefixCommand, resolvePrefixAccessKey } from '../utils/messageAdapter.js';
import { resolveCommandAlias, resolveSubcommandAlias } from '../config/commands/commandAliases.js';
import { getPrefixRestriction } from '../config/commands/prefixRestrictions.js';
import { getGuildConfig } from '../services/config/guildConfig.js';
import { getCommandPrefix, getBotMessage, isBotOwner, isCommandCategoryEnabled, isMaintenanceMode } from '../config/bot.js';
import { enforceAbuseProtection, formatCooldownDuration } from '../utils/abuseProtection.js';
import { createEmbed } from '../utils/embeds.js';
import { isCommandEnabled } from '../services/commandAccessService.js';
import {
  getCountingGameConfig,
  saveCountingGameConfig,
  isValidCountingMessage,
  recordCorrectCount,
} from '../services/countingGameService.js';

export default {
  name: Events.MessageCreate,
  async execute(message, client) {
    try {
      if (message.author.bot || !message.guild) return;
      // Restrict mentions of the protected host role to authorized hosts in the two farm channels.
      const protectedRoleId = '1571956072862851095';
      const authorizedRoleId = '1571956072896532673';
      const allowedChannelIds = new Set([
        '1571956075366711400',
        '1571956075526365272',
      ]);
      if (message.mentions.roles.has(protectedRoleId)) {
        const isAuthorizedHost = message.member?.roles?.cache?.has(authorizedRoleId) === true;
        const isAllowedChannel = allowedChannelIds.has(message.channel.id);
        if (!isAuthorizedHost || !isAllowedChannel) {
          await message.delete().catch((error) => {
            logger.warn('Could not delete unauthorized protected-role mention:', {
              messageId: message.id,
              channelId: message.channel.id,
              userId: message.author.id,
              error: error.message,
            });
          });
          return;
        }
      }
      try {
        if (await handleAntiRaid(message,client,{auditChannelId:async()=>{const cfg=await getGuildConfig(client,message.guild.id);return cfg?.logging?.channels?.audit||cfg?.logging?.channelId||cfg?.logChannelId;}})) return;
      } catch(error) { logger.error('Anti-raid protection failed:',error); }
      if (/^!purchase(?:\\s|$)/i.test(message.content.trim())) {
        await handleCoinPurchase(message, client);
        return;
      }
      if (await handleTimezoneMessage(message)) return;

      logger.debug(`Message received from ${message.author.tag}: ${message.content}`);

      const countingProcessed = await handleCountingGame(message, client);
      if (countingProcessed) {
        return;
      }

      await handlePrefixCommand(message, client);

    } catch (error) {
      logger.error('Error in messageCreate event:', error);
    }
  }
};


const COIN_SHOP_ITEMS = [
  { name: 'decoration', display: 'Decoration', price: 2500 },
  { name: 'epic skin', display: 'Epic Skin', price: 7500 },
  { name: 'legendary skin', display: 'Legendary Skin', price: 10500 },
  { name: '$20 usd', display: '$20 USD', price: 15000 },
  { name: '20 usd', display: '$20 USD', price: 15000 },
  { name: '20 dollars', display: '$20 USD', price: 15000 },
  { name: 'custom role', display: 'Custom Role (30 days)', price: 15000 },
  { name: 'monthly subscription', display: 'Monthly Subscription', price: 15000 },
  { name: 'subscription', display: 'Monthly Subscription', price: 15000 },
  { name: '1k lattice', display: '1K Lattice', price: 5000 },
  { name: 'nitro', display: 'Nitro', price: 5000 },
];
async function handleCoinPurchase(message, client) {
  const flower = '<:pinkflower:1582469744265658591>';
  const desert = '<a:pink_desert:1583286366123593728>';
  const rawName = message.content.trim().replace(/^!purchase\\s*/i, '').trim().toLowerCase();
  if (!rawName) return message.reply('Please include an item name. Example: `!purchase Nitro`');
  const item = COIN_SHOP_ITEMS.find(x => x.name === rawName);
  if (!item) return message.reply('I could not find that item. Use `/shop` to see the available items.');
  const roles = message.member?.roles;
  const roleAllowed = ['1571956072892342291','1571956072896532673','1571956072934154370','1571956072942411897']
    .some(id => roles?.cache?.has(id) || (Array.isArray(roles) && roles.includes(id)));
  if (!roleAllowed) {
    return message.reply('You do not have access to Divine Coins purchases.');
  }
  try {
    const { wallet } = await walletTransaction(client, message.guild.id, message.author.id, current => {
      if (current.coins < item.price) {
        const error = new Error('INSUFFICIENT_COINS');
        error.balance = current.coins;
        throw error;
      }
      current.coins -= item.price;
      current.purchases = Array.isArray(current.purchases) ? current.purchases : [];
      current.purchases.push({ item: item.display, price: item.price, purchasedAt: Date.now(), status: 'pending' });
      if (current.purchases.length > 50) current.purchases.shift();
    });
    const embed = new EmbedBuilder().setColor(0xFFFFFF)
      .setAuthor({ name: 'DIVINE ୨୧ PURCHASE RECEIPT', iconURL: client.user.displayAvatarURL() })
      .setTitle(`${flower} Purchase recorded!`)
      .setDescription(`**${message.author}** purchased **${item.display}**.\\n${desert} Staff fulfillment is pending; keep this receipt for reference.`)
      .addFields(
        { name: 'Item', value: item.display, inline: true },
        { name: 'Cost', value: `<:0001_asulacoin:1581529966770659400> ${item.price.toLocaleString()} coins`, inline: true },
        { name: 'Remaining balance', value: `<:0001_asulacoin:1581529966770659400> ${wallet.coins.toLocaleString()} coins`, inline: true },
      )
      .setFooter({ text: 'DIVINE • COIN BOUTIQUE' }).setTimestamp();
    return message.reply({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (error) {
    if (error.message === 'INSUFFICIENT_COINS') {
      return message.reply(`You need **${item.price.toLocaleString()} coins** for **${item.display}**, but your balance is only **${(error.balance || 0).toLocaleString()} coins**.`);
    }
    logger.error('Divine coin shop purchase failed:', error);
    return message.reply('Your purchase could not be processed right now. Your coins have not been deducted.');
  }
}

async function handlePrefixCommand(message, client) {
  try {
    const guildConfig = await getGuildConfig(client, message.guild.id);
    const prefix = guildConfig?.prefix || getCommandPrefix();
    const parsed = parseModerationShortcut(message.content, prefix) || parseMusicShortcut(message.content, prefix) || parsePrefixCommand(message.content, /^\\.r(?:\\s|$)/i.test(message.content) ? '.' : prefix);
    
    if (!parsed) {
      return; 
    }

    let { commandName, args } = parsed;
    if (commandName === 'r' && args.length > 2) args = [args[0], args.slice(1).join(' ')];

    const musicPrefixShortcut = commandName.toLowerCase();
    const MUSIC_PREFIX_SHORTCUTS = new Set(['leave', 'pause', 'resume', 'skip', 'stop', 'volume']);
    if (MUSIC_PREFIX_SHORTCUTS.has(musicPrefixShortcut)) {
      commandName = 'music';
      args = [musicPrefixShortcut, ...args];
    }

    logger.info(`Prefix command detected: ${commandName}, args: ${args.join(', ')}`);

    const resolvedCommandName = resolveCommandAlias(commandName);
    logger.info(`Resolved command name: ${resolvedCommandName}`);
    const command = client.commands.get(resolvedCommandName);

    if (!command) {
      logger.warn(`Command not found: ${resolvedCommandName}`);
      return; 
    }

    if (isMaintenanceMode() && !isBotOwner(message.author.id)) {
      await message.channel.send({
        embeds: [createEmbed({
          title: 'Maintenance Mode',
          description: getBotMessage('maintenanceMode'),
          color: 'warning',
        })],
      }).catch(() => {});
      return;
    }

    if (!isCommandCategoryEnabled(command.category)) {
      await message.channel.send({
        embeds: [createEmbed({
          title: 'Feature Disabled',
          description: getBotMessage('commandDisabled'),
          color: 'error',
        })],
      }).catch(() => {});
      return;
    }

    const restriction = getPrefixRestriction(command, args, resolveSubcommandAlias);
    if (!supportsPrefixExecution(command) || restriction.blocked) {
      if (restriction.blocked && restriction.reason) {
        const embed = createEmbed({
          title: 'Slash Command Only',
          description: `${restriction.reason}\\nUse `/${resolvedCommandName}` instead.`,
          color: 'info',
        });
        await message.channel.send({ embeds: [embed] }).catch(() => {});
      }
      return;
    }

    if (!(await isCommandEnabled(client, message.guild.id, resolvePrefixAccessKey(command.data, args), command.category))) {
      const embed = createEmbed({
        title: 'Command Disabled',
        description: 'This command has been disabled for this server.',
        color: 'error',
      });
      await message.channel.send({ embeds: [embed] }).catch(() => {});
      return;
    }

    const mockInteractionForProtection = {
      guildId: message.guild.id,
      user: message.author,
    };
    const abuseProtection = await enforceAbuseProtection(
      mockInteractionForProtection,
      command,
      resolvedCommandName,
    );
    if (!abuseProtection.allowed) {
      const formattedCooldown = formatCooldownDuration(abuseProtection.remainingMs);
      const embed = createEmbed({
        title: 'Command Cooldown',
        description: `This command is on cooldown. Please wait ${formattedCooldown} before trying again.`,
        color: 'error',
      });
      await message.channel.send({ embeds: [embed] }).catch(() => {});
      return;
    }

    logger.info(`Executing prefix command: ${prefix}${commandName} (resolved to ${resolvedCommandName}) by ${message.author.tag}`);
    
    if (resolvedCommandName === 'r' && isRoleStyleCommand(message.content)) return await handleRoleStyleMessage(message);
    await executePrefixCommand(command, message, args, client, parsed.prefix || prefix, guildConfig);
  } catch (error) {
    logger.error('Error handling prefix command:', error);
  }
}

async function handleCountingGame(message, client) {
  try {
    const config = await getCountingGameConfig(client, message.guild.id);
    if (!config.enabled || !config.channelId || message.channel.id !== config.channelId) {
      return false;
    }

    const content = message.content.trim();
    const validCount = isValidCountingMessage(content, config);
    const invalidAttempt = !validCount || message.author.id === config.lastUserId;

    if (invalidAttempt) {
      await message.delete().catch(() => {});
      await saveCountingGameConfig(client, message.guild.id, {
        ...config,
        nextNumber: 1,
        lastUserId: null,
        currentStreak: 0,
      });

      const failureMessage = await message.channel.send(`❌ Count broken by <@${message.author.id}>. The sequence has been reset to **1**.`);
      setTimeout(() => {
        failureMessage.delete().catch(() => {});
      }, 10000);

      return true;
    }

    await recordCorrectCount(client, message.guild.id, message.author.id);
    return true;
  } catch (error) {
    logger.error('Error handling counting game:', error);
    return false;
  }
}
