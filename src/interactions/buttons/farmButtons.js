import { MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, StringSelectMenuBuilder } from 'discord.js';
import { farmConfig, memberHasFarmRole } from '../../services/farm/config.js';
import { getActiveFarm, mutateActiveFarm, refreshFarmMessage, earlyReasons, announceFarmStart } from '../../services/farm/sessionService.js';

import { withRecordLock } from '../../services/farm/records.js';

const handler = action => ({
  name: `farm_${action}`,
  async execute(interaction, client) {
    if (!interaction.inGuild()) return interaction.reply({ content: 'Server only.', flags: MessageFlags.Ephemeral });
    const session = await getActiveFarm(client, interaction.guildId, interaction.message.id);
    if (!session || session.messageId !== interaction.message.id) return interaction.reply({ content: 'This farm is no longer active.', flags: MessageFlags.Ephemeral });
    if (action === 'addalts') {
      if (session.hostId !== interaction.user.id) return interaction.reply({ content:'Only the host can add alt accounts.', flags:MessageFlags.Ephemeral });
      const available=12-1-session.altAccounts-session.players.length;
      if(available<=0)return interaction.reply({content:'This farm is full (12/12 spots).',flags:MessageFlags.Ephemeral});
      const modal=new ModalBuilder().setCustomId('farm_addaltsmodal:'+session.messageId).setTitle('Add Alt Accounts');
      modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('amount').setLabel('Number of alt accounts to add (1–'+available+')').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(2)));
      return interaction.showModal(modal);
    }
    if (action === 'removealts') {
      if (session.hostId !== interaction.user.id) return interaction.reply({ content: 'Only the host can remove alt accounts.', flags: MessageFlags.Ephemeral });
      if (session.altAccounts < 1) return interaction.reply({ content: 'No alt accounts to remove.', flags: MessageFlags.Ephemeral });
      const modal = new ModalBuilder().setCustomId('farm_removealtsmodal:'+session.messageId).setTitle('Remove alt accounts');
      modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('amount').setLabel('Number of alt accounts to remove').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(2)));
      return interaction.showModal(modal);
    }
    if (action === 'end') {
      if (session.hostId !== interaction.user.id) {
        return interaction.reply({ content: 'Only the host who started this farm can end it early.', flags: MessageFlags.Ephemeral });
      }
      const menu=new StringSelectMenuBuilder().setCustomId('farm_earlyreason').setPlaceholder('Why did the farm end early?').addOptions(Object.entries(earlyReasons).map(([value,label])=>({value:session.messageId+':'+value,label})));
      return interaction.reply({content:'Select the reason for ending your farm early.',components:[new ActionRowBuilder().addComponents(menu)],flags:MessageFlags.Ephemeral});
    }
    if (farmConfig.roles.blacklist && interaction.member.roles?.cache?.has(farmConfig.roles.blacklist)) return interaction.reply({ content: 'You cannot join this farm.', flags: MessageFlags.Ephemeral });
    await interaction.deferUpdate();
    await withRecordLock(client,interaction.guildId,'activeMonitor',async()=>{
      const result=await mutateActiveFarm(client,interaction.guildId,interaction.message.id,current=>{
        if(action==='join'&&interaction.user.id!==current.hostId&&!current.players.includes(interaction.user.id)&&1+current.altAccounts+current.players.length>=12)return 'This farm is full (12/12 spots).';
        const players=new Set(current.players);
        if(action==='join'&&interaction.user.id!==current.hostId)players.add(interaction.user.id);
        else players.delete(interaction.user.id);
        current.players=[...players];
        if(!current.fullStartedAt&&1+current.altAccounts+current.players.length>=12)current.fullStartedAt=Date.now();
      });
      if(result.error)return interaction.followUp({content:result.error,flags:MessageFlags.Ephemeral});
      if(result.session.fullStartedAt)await announceFarmStart(client,interaction.guildId,result.session.messageId);
      await refreshFarmMessage(client,result.session);
    });
  },
});

export default [handler('join'), handler('leave'), handler('end'), handler('removealts'), handler('addalts')];
