import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { Collection } from 'discord.js';
import { logger } from '../../utils/logger.js';
import botConfig from '../../config/bot.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MAX_COMMANDS = 100;
const COMMAND_COUNT_WARN_THRESHOLD = 90;
// Retire the legacy cash daily and all chat-XP commands. Keep /coins daily.
const retiredLevelCommandNames = new Set(['level', 'rank', 'leaderboard']);
// Booster commands are owned by Kuromi. Retain old code/data, but do not load or register them here.
export const isKuromiBoosterCommand = name => /^(?:boost|lordboost|rankboost|cancelboost|myboost|order|myorders|serverearnings)/.test(String(name));


function getSubcommandInfo(commandData) {
    const subcommands = [];
    
    if (commandData.options) {
        for (const option of commandData.options) {
if (option.type === 1) {
                subcommands.push(option.name);
} else if (option.type === 2) {
                if (option.options) {
                    for (const subOption of option.options) {
if (subOption.type === 1) {
                            subcommands.push(`${option.name}/${subOption.name}`);
                        }
                    }
                }
            }
        }
    }
    
    return subcommands;
}

async function getAllFiles(directory, fileList = []) {
    const files = await fs.readdir(directory, { withFileTypes: true });
    
    for (const file of files) {
        const filePath = path.join(directory, file.name);
        
        if (file.isDirectory()) {
            if (file.name === 'modules') {
                continue;
            }
            await getAllFiles(filePath, fileList);
        } else if (file.name.endsWith('.js')) {
            fileList.push(filePath);
        }
    }
    
    return fileList;
}

export async function loadCommands(client) {
    client.commands = new Collection();
    const commandsPath = path.join(__dirname, '../../commands');
    const commandFiles = await getAllFiles(commandsPath);
    
    logger.info(`Found ${commandFiles.length} command files to load`);
    
    const uniqueCommandNames = new Set();
    
    for (const filePath of commandFiles) {
        try {
            const normalizedPath = filePath.replace(/\\/g, '/');
            
            const commandName = path.basename(filePath, '.js');
            const commandDir = path.dirname(filePath);
            const category = path.basename(commandDir);
            if (isKuromiBoosterCommand(commandName)) continue;
            
            const commandModule = await import(`file://${filePath}`);
            const command = commandModule.default || commandModule;
            
            if (!command.data || !command.execute) {
                logger.warn(`Command at ${filePath} is missing required "data" or "execute" property.`);
                continue;
            }
            
            command.category = category;
            command.filePath = normalizedPath;
            
            const primaryCommandName = command.data.name;
            if (isKuromiBoosterCommand(primaryCommandName)) continue;
            if (category.toLowerCase() === 'leveling') {
                retiredLevelCommandNames.add(primaryCommandName);
                continue;
            }
            if (primaryCommandName === 'daily') continue;
            
            if (!uniqueCommandNames.has(primaryCommandName)) {
                uniqueCommandNames.add(primaryCommandName);
                
                client.commands.set(primaryCommandName, command);
            }
            
            const subcommands = getSubcommandInfo(command.data.toJSON());
            
            logger.info(`Loaded command: ${primaryCommandName} from ${normalizedPath} (category: ${category})`);
            
            if (subcommands.length > 0) {
                logger.info(`  - Subcommands: ${subcommands.join(', ')}`);
            }
            
        } catch (error) {
            logger.error(`Error loading command from ${filePath}:`, error);
        }
    }
    
    const commandsWithSubcommands = Array.from(client.commands.values()).filter(cmd => {
        const subcommands = getSubcommandInfo(cmd.data.toJSON());
        return subcommands.length > 0;
    });
    
    const totalSubcommands = commandsWithSubcommands.reduce((total, cmd) => {
        return total + getSubcommandInfo(cmd.data.toJSON()).length;
    }, 0);
    
    const uniqueCommands = new Set();
    for (const [name, command] of client.commands.entries()) {
        if (command.data && command.data.name) {
            uniqueCommands.add(command.data.name);
        }
    }
    
    logger.info(`Loaded ${uniqueCommands.size} commands`);
    return client.commands;
}

function collectCommandPayloads(client) {
    const commands = [];
    let totalSubcommands = 0;
    const registeredNames = new Set();

    for (const command of client.commands.values()) {
        if (command.registrationScope === 'prefix') continue;
        if (!command.data || typeof command.data.toJSON !== 'function') {
            logger.warn(`Command missing data or toJSON method: ${command}`);
            continue;
        }

        const commandName = command.data.name;
        if (isKuromiBoosterCommand(commandName)) continue;
        logger.debug(`Processing command for registration: ${commandName}`);

        if (registeredNames.has(commandName)) {
            logger.debug(`Skipping duplicate command: ${commandName}`);
            continue;
        }

        registeredNames.add(commandName);
        const commandJson = command.data.toJSON();
        commands.push(commandJson);
        totalSubcommands += getSubcommandInfo(commandJson).length;

        if (process.env.NODE_ENV !== 'production') {
            logger.debug(`Registering command: ${commandName}`);
        }
    }

    return { commands, totalSubcommands };
}

function validateCommands(commands) {
    const validationErrors = [];

    for (const cmd of commands) {
        if (cmd.name && cmd.name.length > 32) {
            validationErrors.push(`Command ${cmd.name} has name longer than 32 chars: "${cmd.name}" (${cmd.name.length} chars)`);
        }
        if (cmd.description && cmd.description.length > 110) {
            validationErrors.push(`Command ${cmd.name} has description longer than 110 chars: "${cmd.description}" (${cmd.description.length} chars)`);
        }

        if (!cmd.options) {
            continue;
        }

        for (const option of cmd.options) {
            if (option.name && option.name.length > 32) {
                validationErrors.push(`Command ${cmd.name} option ${option.name} has name longer than 32 chars: "${option.name}" (${option.name.length} chars)`);
            }
            if (option.description && option.description.length > 110) {
                validationErrors.push(`Command ${cmd.name} option ${option.name} has description longer than 110 chars: "${option.description}" (${option.description.length} chars)`);
            }

            if (option.choices) {
                for (const choice of option.choices) {
                    if (choice.name && choice.name.length > 110) {
                        validationErrors.push(`Command ${cmd.name} option ${option.name} choice ${choice.name} has name longer than 110 chars: "${choice.name}" (${choice.name.length} chars)`);
                    }
                    if (choice.value && choice.value.length > 100) {
                        validationErrors.push(`Command ${cmd.name} option ${option.name} choice ${choice.name} has value longer than 100 chars: "${choice.value}" (${choice.value.length} chars)`);
                    }
                }
            }

            if (!option.options) {
                continue;
            }

            for (const subOption of option.options) {
                if (subOption.name && subOption.name.length > 32) {
                    validationErrors.push(`Command ${cmd.name} subcommand ${option.name} option ${subOption.name} has name longer than 32 chars: "${subOption.name}" (${subOption.name.length} chars)`);
                }
                if (subOption.description && subOption.description.length > 110) {
                    validationErrors.push(`Command ${cmd.name} subcommand ${option.name} option ${subOption.name} has description longer than 110 chars: "${subOption.description}" (${subOption.description.length} chars)`);
                }

                if (!subOption.choices) {
                    continue;
                }

                for (const choice of subOption.choices) {
                    if (choice.name && choice.name.length > 110) {
                        validationErrors.push(`Command ${cmd.name} subcommand ${option.name} option ${subOption.name} choice ${choice.name} has name longer than 110 chars: "${choice.name}" (${choice.name.length} chars)`);
                    }
                    if (choice.value && choice.value.length > 100) {
                        validationErrors.push(`Command ${cmd.name} subcommand ${option.name} option ${subOption.name} choice ${choice.name} has value longer than 100 chars: "${choice.value}" (${choice.value.length} chars)`);
                    }
                }
            }
        }
    }

    if (validationErrors.length > 0) {
        logger.error('Command validation failed. Errors:');
        validationErrors.forEach((error) => logger.error(`  - ${error}`));
        throw new Error(`Command validation failed with ${validationErrors.length} errors`);
    }
}

function prepareCommandsForRegistration(commands) {
    if (commands.length >= COMMAND_COUNT_WARN_THRESHOLD) {
        logger.warn(`Command count (${commands.length}) is near Discord's ${MAX_COMMANDS} global command limit`);
    }

    if (commands.length <= MAX_COMMANDS) {
        return commands;
    }

    logger.warn(`Command count (${commands.length}) exceeds Discord limit (${MAX_COMMANDS}), truncating...`);
    const truncated = commands.slice(0, MAX_COMMANDS);
    logger.info(`Truncated to ${truncated.length} commands for registration`);
    return truncated;
}

async function registerGlobalCommands(client, clientId, commands, totalSubcommands) {
    const testGuildId = process.env.TEST_GUILD_ID?.trim();
    const retiredCommandNames = new Set(['daily', ...retiredLevelCommandNames, 'arcade','vouch','boostvouchs','pay','altcheck','altlogs','altstats','altsettings','altwhitelist','boosterweekly','boostermonthly','rankboostcalculator','lordboostcalculator','watcher-setup','watcher-panel','watcher-report']);
    if (!['alt','watcher'].every(name=>commands.some(c=>c.name===name))) throw new Error('Consolidated command missing; registration aborted');
    const retired = name => retiredCommandNames.has(name) || isKuromiBoosterCommand(name);
    commands = commands.filter(c=>!retired(c.name));
    const farmCommands = commands.filter(command => client.commands.get(command.name)?.registrationScope === 'guild' || command.name === 'boosterhelp' || command.name === 'promoterhelp' || command.name === 'boosterearnings' || command.name === 'boosterpayment' || command.name === 'cancelboostrequest' ||
  command.name === 'myboostrequests' ||
  command.name === 'rankboostcalculator' ||
  command.name === 'lordboostcalculator' ||
  command.name === 'boosterorderfail' ||
  command.name === 'boosterordercancel' ||
  command.name === 'boosterorderreopen' ||
  command.name === 'boosterordercomplete' ||
  command.name === 'boosterorderreminder' ||
  command.name === 'boosterorderdeadline' ||
  command.name === 'boosterorderpriority' ||
  command.name === 'boosterordernotes' ||
  command.name === 'boosterorderlogs' ||
  command.name === 'boosterreassignhistory' ||
  command.name === 'boosterreassign' ||
  command.name === 'boosterassignments' ||
  command.name === 'boosteralerts' ||
  command.name === 'boostermonthly' ||
  command.name === 'boosterweekly' ||
  command.name === 'boostercompare' ||
  command.name === 'boosterprofile' ||
  command.name === 'boosteractivity' ||
  command.name === 'boosterrestoreorder' ||
  command.name === 'boosterarchive' ||
  command.name === 'boosterremoveorder' ||
  command.name === 'boostersearch' ||
  command.name === 'boosterreport' ||
  command.name === 'boosterperformance' ||
  command.name === 'boosterhistory' ||
  command.name === 'boosterleaderboard' ||
  command.name === 'boosterrespond' ||
  command.name === 'boosterworkload' ||
  command.name === 'boosterroster' ||
  command.name === 'boosteravailability' ||
  command.name === 'boosternotifications' ||
  command.name === 'boosterdashboard' ||
  command.name === 'boosterpanel' ||
  command.name === 'boosterprogress' ||
  command.name === 'myorders' ||
  command.name === 'orderstats' ||
  command.name === 'orderstatus' ||
  command.name === 'orderupdate' ||
  command.name === 'orderassignment' ||
  command.name === 'altsettings' || command.name === 'altstats' || command.name === 'altwhitelist' || command.name === 'altlogs' || command.name === 'altcheck' || command.name === 'watcher-setup' || command.name === 'watcher-panel' ||
  command.name === 'watcher-report' ||
  command.name === 'trainerhours' ||
  command.name === 'trainerratings' ||
  command.name === 'removetrainerrating' ||
  command.name === 'resettrainerratings' ||
  command.name === 'trainerleaderboard' ||
  command.name === 'trainerstats' ||
  command.name === 'ratetrainer' ||
  command.name === 'resetpromotions' ||
  command.name === 'link' ||
  command.name === 'overdue' ||
  command.name === 'promotioncheck' ||
  command.name === 'searchpromotions' ||
  command.name === 'mypromotions' ||
  command.name === 'promoterlog' ||
  command.name === 'testhostrole' ||
  command.name === 'testhostannouncement' ||
  command.name === 'hostoftheweek' ||
  command.name === 'quotastatus' ||
  command.name === 'renewfarm' ||
  command.name === 'activefarms' ||
  command.name === 'startfarm' || command.name === 'farmhelp' || command.name === 'cancelfarm' || command.name === 'endfarmearly' || command.name === 'hostcheck' || command.name === 'hostleaderboard' || command.name === 'hostlog' || command.name === 'mylogs' || command.name === 'reportplayer' || command.name === 'resetlogs' || command.name === 'searchlogs' || command.name === 'vouchhost' || command.name === 'hostvouchs' || command.name === 'vouchstats');
    if (testGuildId) {
        if (!/^\d{17,20}$/.test(testGuildId)) throw new Error('TEST_GUILD_ID must be a valid Discord server ID');
        if (!clientId) throw new Error('CLIENT_ID is required for slash command registration');

        if (!farmCommands.some(command => command.name === 'startfarm')) throw new Error('Farm command startfarm was not loaded');
        validateCommands(farmCommands);
        if (farmCommands.length > MAX_COMMANDS) throw new Error('Test guild command limit exceeded; registration aborted');
        logger.info(`Registering ${farmCommands.length} farm commands in test guild ${testGuildId}`);
        const registered = await client.rest.put(`/applications/${clientId}/guilds/${testGuildId}/commands`, { body: farmCommands });
        console.log('[command capacity] test guild slash commands='+registered.filter(c=>(c.type||1)===1).length+'/'+MAX_COMMANDS+' retired remaining='+registered.filter(c=>retired(c.name)).length);
        for(const name of ['alt','watcher']) console.log('[command registration] guild='+testGuildId+' application='+clientId+' '+name+' loaded='+client.commands.has(name)+' requested='+farmCommands.some(c=>c.name===name)+' registered='+registered.some(c=>c.name===name));
        logger.info(`Successfully registered ${farmCommands.length} farm test guild commands`);
        return;
    }
    if (!clientId) {
        throw new Error('CLIENT_ID is required for slash command registration');
    }

    if (!client.rest) {
        throw new Error('Discord REST client is not available for slash command registration');
    }

    const guildId = process.env.GUILD_ID?.trim();
    if (!guildId || !/^\d{17,20}$/.test(guildId)) throw new Error('Valid GUILD_ID required for production farm registration');
    const farmNames = new Set(farmCommands.map(c => c.name));
    const globalCommands = commands.filter(c => !farmNames.has(c.name));
    validateCommands(globalCommands);
    validateCommands(farmCommands);
    if (globalCommands.length > MAX_COMMANDS || farmCommands.length > MAX_COMMANDS) throw new Error('Command limit exceeded; registration aborted without truncation');
    const guildRoute = `/applications/${clientId}/guilds/${guildId}/commands`;
    const existing = await client.rest.get(guildRoute);
    const preserved = existing.filter(c => c.type !== 1 || (!farmNames.has(c.name) && !retired(c.name))).map(({id,application_id,guild_id,version,...c})=>c);
    const combined = [...preserved,...farmCommands];
    if (combined.filter(c => (c.type || 1) === 1).length > MAX_COMMANDS) throw new Error('Guild command limit exceeded; existing commands preserved');
    logger.info(`Command capacity: global ${globalCommands.length}/${MAX_COMMANDS}; production guild ${combined.filter(c => (c.type || 1) === 1).length}/${MAX_COMMANDS}`);
    const registeredGuild = await client.rest.put(guildRoute,{body:combined});
    console.log('[command capacity] production guild slash commands='+registeredGuild.filter(c=>(c.type||1)===1).length+'/'+MAX_COMMANDS+' retired remaining='+registeredGuild.filter(c=>retired(c.name)).length);
    for(const name of ['alt','watcher']) console.log('[command registration] '+name+' registered='+registeredGuild.some(c=>c.name===name));
    logger.info(`Registered ${farmCommands.length} farm commands in production guild ${guildId}`);
    commands = globalCommands;
    logger.info(`Preparing to register ${commands.length} commands globally`);
    logger.info('Validating commands before registration...');
    validateCommands(commands);
    logger.info('Command validation passed');

    const commandsToRegister = prepareCommandsForRegistration(commands);

    // Bulk overwrite replaces global commands without a separate destructive clear.

    logger.info(`Registering ${commandsToRegister.length} global commands...`);
    await client.rest.put(`/applications/${clientId}/commands`, { body: commandsToRegister });
    logger.info(`Successfully registered ${commandsToRegister.length} global commands`);
    logger.info('Global commands may take up to an hour to appear in all servers on first deploy');
}

export async function registerCommands(client, options = {}) {
    const { clientId = null } = options;

    try {
        const { commands, totalSubcommands } = collectCommandPayloads(client);
        await registerGlobalCommands(client, clientId, commands, totalSubcommands);
    } catch (error) {
        logger.error('Error registering commands:', error);
        throw error;
    }
}

export async function reloadCommand(client, commandName) {
    const command = client.commands.get(commandName);
    
    if (!command) {
        return { success: false, message: `Command "${commandName}" not found` };
    }
    
    try {
        const commandPath = path.resolve(command.filePath);
        const moduleUrl = pathToFileURL(commandPath);
        moduleUrl.searchParams.set('t', Date.now().toString());

        const newCommand = (await import(moduleUrl.href)).default;
        
        client.commands.set(commandName, newCommand);
        
        logger.info(`Reloaded command: ${commandName}`);
        return { success: true, message: `Successfully reloaded command "${commandName}"` };
    } catch (error) {
        logger.error(`Error reloading command "${commandName}":`, error);
        return { success: false, message: `Error reloading command: ${error.message}` };
    }
}