import { ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags } from 'discord.js';
import { submitBoostRequest } from '../../services/farm/boostRequests.js';

import {heroes,tiers,boostPrice} from '../../services/farm/lordPricing.js';
import { promotionalPrice, isPromotionActive, promotionLabel } from '../../services/farm/promotion.js';
import {heroRoster} from '../../services/farm/heroRoster.js';
const money = value => `$${value.toFixed(2)}`;
const options = arr => arr.map((name, i) => ({ label: name.slice(0, 100), value: String(i) }));
const groups = [heroRoster.Vanguard,heroRoster.Duelist,heroRoster.Strategist];
const groupLabels = ['Vanguard','Duelist (Damage)','Strategist'];

function view(state, nonce) {
  const { group, hero, start, end, items } = state;
  const subtotal = items.reduce((sum, item) => sum + promotionalPrice(item.cost), 0);
  const currentBase = hero !== null && end > start ? boostPrice(heroes[hero], start, end) : null;
  const current = currentBase === null ? null : promotionalPrice(currentBase);
  const lines = items.map((x,i) => `**${i+1}.** ${x.hero}: ${tiers[x.start][0]} → ${tiers[x.end][0]} — **${money(promotionalPrice(x.cost))}**`);
  const description = [
    'Choose a hero, current proficiency and desired proficiency. Click **Add Character** to include it in your estimate.',
    '',
    `**Selected hero:** ${hero === null ? 'None' : heroes[hero]}`,
    `**Current:** ${tiers[start][0]}`,
    `**Desired:** ${tiers[end][0]}`,
    `**This character:** ${current === null ? 'Choose a higher desired level' : money(current)}`,
    '',
    '**Characters added:**',
    ...(lines.length ? lines : ['None yet']),
    '',
    `${promotionLabel()}**Total so far: ${money(subtotal)}**`
  ].join('\n');
  const embed = new EmbedBuilder().setColor(0x5865F2).setTitle('🌟 Lord Boost Calculator')
    .setDescription(description.slice(0, 4000))
    .setFooter({ text: 'Price estimate only · Selected heroes have custom pricing · Champion = level 50' });
  const select = (id, placeholder, opts, selected) => new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder().setCustomId(`lordcalc_${id}:${nonce}`).setPlaceholder(placeholder)
      .addOptions(opts.map(x => ({ ...x, default: x.value === String(selected) })))
  );
  const groupOptions = groupLabels.map((label, i) => ({ label, value: String(i) }));
  const page = state.page || 0;
  const heroOptions = groups[group].slice(page*24,page*24+24).map(name => ({ label: name, value: String(heroes.indexOf(name)) }));
  if(groups[group].length>24) heroOptions.push({label:page?'← Previous characters':'More characters →',value:'page'});
  const levelOptions = tiers.map(([name, price], i) => ({ label: `${name} — ${money(promotionalPrice(hero === null ? price : boostPrice(heroes[hero], 0, i)))}`, value: String(i) }));
  const rows = [
    select('group','Select character role',groupOptions,group),
    select('hero','Select Marvel Rivals character',heroOptions,hero),
    select('start','Current proficiency level',levelOptions,start),
    select('end','Desired proficiency level',levelOptions,end),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`lordcalc_add:${nonce}`).setStyle(ButtonStyle.Success).setLabel('Add Character'),
      new ButtonBuilder().setCustomId(`lordcalc_total:${nonce}`).setStyle(ButtonStyle.Primary).setLabel('Calculate Total'),
      new ButtonBuilder().setCustomId(`lordcalc_reset:${nonce}`).setStyle(ButtonStyle.Secondary).setLabel('Reset')
    )
  ];
  return { embeds: [embed], components: rows, allowedMentions: { parse: [] } };
}

export default {
  name: 'lordcalc',
  async execute(interaction) {
    if (!interaction.inGuild() || (process.env.TEST_GUILD_ID && interaction.guildId !== process.env.TEST_GUILD_ID))
      return interaction.reply({ content: 'Test server only.', flags: MessageFlags.Ephemeral });
    if (interaction.customId !== 'lordcalc:open')
      return interaction.reply({ content: 'Please use the calculator button again.', flags: MessageFlags.Ephemeral });
    const nonce = interaction.id;
    const state = { group: 0, hero: null, start: 0, end: 4, items: [] };
    await interaction.reply({ ...view(state, nonce), flags: MessageFlags.Ephemeral });
    const reply = await interaction.fetchReply();
    const collector = reply.createMessageComponentCollector({
      filter: i => i.user.id === interaction.user.id && i.customId.endsWith(`:${nonce}`),
      time: 14 * 60 * 1000,
      idle: 5 * 60 * 1000
    });
    collector.on('collect', async i => {
      try {
        await i.deferUpdate();
        const action = i.customId.split(':')[0];
        if (action === 'lordcalc_group') {
          state.group = Number(i.values[0]); state.page=0;
          state.hero = null;
        } else if (action === 'lordcalc_hero') {
          if(i.values[0]==='page'){state.page=state.page?0:1;state.hero=null;}else state.hero = Number(i.values[0]);
        } else if (action === 'lordcalc_start') {
          state.start = Number(i.values[0]);
        } else if (action === 'lordcalc_end') {
          state.end = Number(i.values[0]);
        } else if (action === 'lordcalc_reset') {
          state.items = []; state.hero = null; state.start = 0; state.end = 4; state.group = 0; state.page=0;
        } else if (action === 'lordcalc_add') {
          if (state.hero === null || state.end <= state.start)
            return i.followUp({ content: 'Choose a character and a desired level above its current level.', flags: MessageFlags.Ephemeral });
          if (state.items.length >= 15)
            return i.followUp({ content: 'Maximum 15 characters per estimate. Calculate your total or reset.', flags: MessageFlags.Ephemeral });
          state.items.push({ hero: heroes[state.hero], start: state.start, end: state.end, cost: boostPrice(heroes[state.hero], state.start, state.end) });
          state.hero = null;
        } else if (action === 'lordcalc_request') {
          return i.editReply({components:[new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`lordcalc_openticket:${nonce}`).setStyle(ButtonStyle.Success).setLabel('Open Boost Ticket'),
            new ButtonBuilder().setCustomId(`lordcalc_back:${nonce}`).setStyle(ButtonStyle.Secondary).setLabel('Back')
          )]});
        } else if (action === 'lordcalc_back') {
          return i.editReply({components:[new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`lordcalc_request:${nonce}`).setStyle(ButtonStyle.Success).setLabel('Request This Boost')
          )]});
        } else if (action === 'lordcalc_openticket') {
          if (!state.finalItems?.length) return i.followUp({ content: 'Calculate your total first.', flags: MessageFlags.Ephemeral });
          await i.deferUpdate();
          const items = state.finalItems.map(x=>({hero:x.hero,start:tiers[x.start][0],end:tiers[x.end][0],cost:x.cost}));
          const total = items.reduce((sum,x)=>sum+x.cost,0);
          const summary = items.map(x=>`${x.hero}: ${x.start} → ${x.end} ($${x.cost.toFixed(2)})`).join('; ');
          try {
            const response = await submitBoostRequest(i, i.client, {type:'Lord Boost',summary,total,details:{items,discountPercent:isPromotionActive()?20:0}});
            if (response.error) return i.editReply({content:response.error,embeds:[],components:[]});
            collector.stop('finished');
            return i.editReply({content:`✅ Request \`${response.request.request_id}\` submitted in <#${response.ticketChannelId}> for manager review. Estimate: ${total.toFixed(2)}. ${response.warning||''}`,embeds:[],components:[]});
          } catch { return i.editReply({content:'Could not submit the request. Please try again.',embeds:[],components:[]}); }
        } else if (action === 'lordcalc_total') {
          const pending = state.hero !== null && state.end > state.start
            ? [{ hero: heroes[state.hero], start: state.start, end: state.end, cost: boostPrice(heroes[state.hero], state.start, state.end) }] : [];
          const all = [...state.items, ...pending];
          if (!all.length) return i.followUp({ content: 'Add or select at least one character with a higher desired level first.', flags: MessageFlags.Ephemeral });
          const discountedItems = all.map(x => ({ ...x, cost: promotionalPrice(x.cost) }));
          const total = discountedItems.reduce((sum, x) => sum + x.cost, 0);
          const summary = discountedItems.map((x, j) => `**${j+1}. ${x.hero}** · ${tiers[x.start][0]} → ${tiers[x.end][0]} · **${money(x.cost)}**`).join('\\n');
          const embed = new EmbedBuilder().setColor(0x2ECC71).setTitle('🌟 Lord Boost Price Estimate')
            .setDescription(`${summary}\\n\\n${promotionLabel()}**TOTAL: ${money(total)}**\\n\\n*Estimate only; no payment or order has been created.*`.slice(0, 4096));
          state.finalItems = discountedItems;
          await i.editReply({ embeds: [embed], components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`lordcalc_request:${nonce}`).setStyle(ButtonStyle.Success).setLabel('Request This Boost')
          )], allowedMentions: { parse: [] } });


        }
        await i.update(view(state, nonce));
      } catch (error) {
        console.error('[lordcalc] component interaction failed:', error);
        const message = 'The calculator could not update. Please reopen it; the error has been logged for staff.';
        if (i.deferred || i.replied) await i.editReply({ content: message, embeds: [], components: [] }).catch(() => {});
        else await i.reply({ content: message, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    });
    collector.on('end', async (_, reason) => {
      if (reason === 'finished') return;
      await interaction.editReply({ content: 'Calculator session expired. Click the public button to start again.', embeds: [], components: [] }).catch(() => {});
    });
  }
};
