import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { successEmbed } from '../../utils/embeds.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { ModerationService } from '../../services/moderation/moderationService.js';
import { TitanBotError, ErrorTypes } from '../../utils/errorHandler.js';
import { getModerationReason, resolveModerationTarget } from '../../services/moderation/moderationInput.js';
import { BAN_DELETE_DAYS, buildBanNotice } from '../../services/moderation/banNotice.js';

export default {
    data: new SlashCommandBuilder()
        .setName("ban")
        .setDescription("Ban a user from the server")
        .addUserOption((option) =>
            option
                .setName("target")
                .setDescription("The user to ban")
                .setRequired(true),
        )
        .addStringOption((option) =>
            option.setName("reason").setDescription("Reason for the ban"),
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),
    category: "moderation",

    async execute(interaction, config, client) {
        if (!(await InteractionHelper.safeDefer(interaction))) return;
        if (interaction._isPrefixCommand && interaction.options.getString('target')?.toLowerCase() === 'preview') {
            const reason = getModerationReason(interaction, 'Breaking server rules.');
            return InteractionHelper.universalReply(interaction, {
                embeds: [buildBanNotice(interaction.guild.name, reason, BAN_DELETE_DAYS)],
            });
        }
        const { user } = await resolveModerationTarget(interaction, client, { requireMember: false });
        const reason = getModerationReason(interaction, 'No reason provided');

        if (!user) {
            throw new TitanBotError(
                'Missing target user',
                ErrorTypes.USER_INPUT,
                'You must specify a user to ban.',
                { subtype: 'invalid_user' },
            );
        }

        if (user.id === interaction.user.id) {
            throw new TitanBotError(
                'Cannot ban self',
                ErrorTypes.VALIDATION,
                'You cannot ban yourself.',
            );
        }
        if (user.id === client.user.id) {
            throw new TitanBotError(
                'Cannot ban bot',
                ErrorTypes.VALIDATION,
                'You cannot ban the bot.',
            );
        }

        const result = await ModerationService.banUser({
            guild: interaction.guild,
            user,
            moderator: interaction.member,
            reason,
            deleteDays: BAN_DELETE_DAYS,
        });

        await InteractionHelper.universalReply(interaction, {
            embeds: [
                successEmbed(
                    `🚫 **Banned** ${user.tag}`,
                    `**Reason:** ${reason}\n**Case ID:** #${result.caseId}\n**Message cleanup:** Previous ${result.deleteDays} days\n**Ban notice:** ${result.dmDelivered ? "DM delivered" : "DM unavailable"}`,
                ),
            ],
        });
    },
};
