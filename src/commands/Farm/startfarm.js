import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { farmConfig } from '../../services/farm/config.js';
import { canHost, getActiveFarm } from '../../services/farm/sessionService.js';
import { getRunningCustomFarms } from '../../services/farm/customSetup.js';
import { farmPicker } from '../../services/farm/farmSelection.js';

export default {
 data:new SlashCommandBuilder().setName('startfarm').setDescription('Start a farm session (hosts only)')
 .addIntegerOption(option=>option.setName('altaccounts').setDescription('Optional number of alt accounts (0-11)').setMinValue(0).setMaxValue(11)),
 async execute(interaction,guildConfig,client){
  const denied=content=>interaction.reply({content,flags:MessageFlags.Ephemeral});
  if(!interaction.inGuild()||!canHost(interaction.member))return denied('Only farm hosts can start sessions.');
  if(farmConfig.guildId&&interaction.guildId!==farmConfig.guildId)return denied('Farm commands are not enabled in this server.');
  if(!client.db?.isAvailable?.())return denied('Database unavailable. Try again later.');
  if(await getActiveFarm(client,interaction.guildId,interaction.user.id)||(await getRunningCustomFarms(client,interaction.guildId)).some(f=>f.hostId===interaction.user.id))return denied('You already have an active farm. End it before starting another.');
  return interaction.reply(farmPicker(interaction,interaction.options.getInteger('altaccounts')??0));
 }
};
