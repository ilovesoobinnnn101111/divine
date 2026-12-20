import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMusicShortcut, normalizeMusicQuery, parseVolumeLevel } from '../src/services/music/musicInput.js';
import { getPrefixRestriction } from '../src/config/commands/prefixRestrictions.js';
import { resolveSubcommandAlias } from '../src/config/commands/commandAliases.js';
import { createMockInteraction, supportsPrefixExecution, resolvePrefixAccessKey } from '../src/utils/messageAdapter.js';
import play from '../src/commands/Music/play.js';
import music from '../src/commands/Music/music.js';
import { buildNowPlayingEmbed, buildQueueEmbed, buildPlayerButtonRows, musicSuccessEmbed, MUSIC_EMOJIS } from '../src/services/music/musicEmbeds.js';

test('music shortcuts preserve full titles and work independently of the configured prefix', () => {
    assert.deepEqual(parseMusicShortcut('.p no one noticed', '!'), {commandName:'play',args:['no one noticed'],prefix:'.'});
    assert.deepEqual(parseMusicShortcut(".p don't stop the music", '!').args, ["don't stop the music"]);
    assert.deepEqual(parseMusicShortcut('.p "Shuffle"', '!').args, ['Shuffle']);
    assert.deepEqual(parseMusicShortcut('.P SHUFFLE', '!').args, ['shuffle']);
    assert.equal(parseMusicShortcut('.p shuffle', '!').commandName, 'music');
    assert.deepEqual(parseMusicShortcut('.volume 100', '!').args, ['volume','100']);
    assert.deepEqual(parseMusicShortcut('.skip', '!').args, ['skip']);
    assert.deepEqual(parseMusicShortcut('!p no one noticed', '!').args, ['no one noticed']);
    assert.equal(parseMusicShortcut('.ping', '!'), null);
    assert.equal(parseMusicShortcut('.r color pink', '!'), null);
    assert.equal(parseMusicShortcut('p no one noticed', '!'), null);
    assert.deepEqual(parseMusicShortcut('.p', '!').args, []);
});

test('normalizes supported links and rejects arbitrary or local URLs', () => {
    assert.equal(normalizeMusicQuery('No One Noticed'), 'No One Noticed');
    assert.equal(normalizeMusicQuery('<https://youtu.be/abcdefghijk>'), 'https://youtu.be/abcdefghijk');
    assert.equal(normalizeMusicQuery('www.youtube.com/watch?v=abcdefghijk'), 'https://www.youtube.com/watch?v=abcdefghijk');
    assert.equal(normalizeMusicQuery('https://music.youtube.com/watch?v=abcdefghijk'), 'https://music.youtube.com/watch?v=abcdefghijk');
    assert.equal(normalizeMusicQuery('https://open.spotify.com/track/abc'), 'https://open.spotify.com/track/abc');
    assert.equal(normalizeMusicQuery('https://soundcloud.com/artist/song'), 'https://soundcloud.com/artist/song');
    for (const input of ['http://127.0.0.1/admin','http://localhost','https://youtube.com.evil.com/x','https://youtube.com@evil.com/x','https://youtube.com/redirect?q=http://localhost','file:///etc/passwd','', 'https://youtube.com:8443/watch?v=x']) {
        assert.throws(() => normalizeMusicQuery(input), undefined, input);
    }
});
test('volume validates integers including zero and the maximum', () => {
    assert.equal(parseVolumeLevel('0'), 0);
    assert.equal(parseVolumeLevel('100'), 100);
    assert.equal(parseVolumeLevel('75'), 75);
    for (const invalid of [101,-1,'5x','10.5','NaN','', '50 extra']) assert.throws(() => parseVolumeLevel(invalid));
});

test('shortcuts resolve to existing permitted command access keys; other slash-only music controls stay restricted', () => {
    assert.equal(supportsPrefixExecution(play), true);
    assert.equal(getPrefixRestriction(play,['setup'],resolveSubcommandAlias).blocked,false);
    for (const [content, key] of [['.p song title','play'],['.p shuffle','music shuffle'],['.skip','music skip'],['.volume 100','music volume']]) {
        const {commandName,args}=parseMusicShortcut(content,'!');
        const command=commandName==='play'?play:music;
        assert.equal(getPrefixRestriction(command,args,resolveSubcommandAlias).blocked,false);
        assert.equal(resolvePrefixAccessKey(command.data,args),key);
    }
    assert.equal(getPrefixRestriction(music,['seek','42'],resolveSubcommandAlias).blocked,true);
});

function fixture() {
    const events=[], replies=[];
    const guild={id:'music-test-'+Math.random(),members:{me:{id:'bot'}}};
    const channel={id:'voice',name:'Music',guild,permissionsFor:()=>({has:()=>true})};
    const textChannel={id:'text',send:async payload=>{replies.push(payload);return {id:'reply',edit:async()=>{}};}};
    const players=new Map();
    const queue=[];
    queue.add=track=>queue.push(track);
    queue.shuffle=()=>{events.push('shuffle');queue.reverse();};
    const player={
        queue,connected:true,current:null,playing:false,paused:false,voiceChannel:channel.id,textChannel:textChannel.id,loop:'none',
        setVolume(level){events.push(['volume',level]);},
        async play(){this.current=this.queue.shift();this.playing=true;events.push('play');},
        stop(){events.push('skip');},
    };
    const client={channels:{cache:new Map()},riffy:{
        nodeMap:new Map([['node',{connected:true}]]),players,
        createConnection(options){events.push(['join',options.voiceChannel]);players.set(guild.id,player);return player;},
        async resolve({query}){events.push(['resolve',query]);return {loadType:'track',tracks:[{info:{title:query,author:'Artist',uri:query,length:100000}}]};},
    }};
    const user={id:'listener',username:'Listener'};
    const message={author:user,member:{id:user.id,voice:{channel},permissions:{has:()=>true}},guild,channel:textChannel,client,id:'msg',createdTimestamp:Date.now(),createdAt:new Date()};
    async function run(content, overrides={}) {
        const {commandName,args}=parseMusicShortcut(content,'!');
        const command=commandName==='play'?play:music;
        const interaction=createMockInteraction({...message,...overrides},command.data,args);
        assert.equal(interaction.options.validateRequired().valid,true);
        await command.execute(interaction,null,client);
    }
    return {events,replies,client,guild,channel,message,player,run};
}

test('song query joins the caller voice channel, plays, queues a link, shuffles, caps volume and skips', async () => {
    const f=fixture();
    await f.run('.p no one noticed');
    assert.deepEqual(f.events.slice(0,4),[['join','voice'],['volume',75],['resolve','no one noticed'],'play']);
    assert.equal(f.player.current.info.title,'no one noticed');
    await f.run('.p https://youtu.be/abcdefghijk');
    await f.run('.p https://soundcloud.com/artist/song');
    assert.equal(f.player.queue.length,2);
    assert.equal(f.player.queue[0].info.uri,'https://youtu.be/abcdefghijk');
    await f.run('.p shuffle');
    assert.equal(f.player.queue[0].info.uri,'https://soundcloud.com/artist/song');
    await f.run('.volume 100');
    assert.ok(f.events.some(e=>Array.isArray(e)&&e[0]==='volume'&&e[1]===100));
    await f.run('.volume 0');
    assert.ok(f.events.some(e=>Array.isArray(e)&&e[0]==='volume'&&e[1]===0));
    await assert.rejects(f.run('.volume 101'),e=>e.userMessage.includes('0 to 100'));
    await assert.rejects(f.run('.volume 20oops'),e=>e.userMessage.includes('0 to 100'));
    await f.run('.skip');
    assert.ok(f.events.includes('skip'));
    assert.ok(f.replies.length>=6);
    assert.ok(f.replies.every(reply => reply.embeds.every(embed => embed.toJSON().color === 0xFFFFFF)));
});

test('voice permissions, offline nodes and cross-channel access are checked', async () => {
    const f=fixture();
    await assert.rejects(f.run('.p song',{member:{voice:{channel:null}}}), e=>e.userMessage.includes('voice channel'));
    f.client.riffy.nodeMap.clear();
    await assert.rejects(f.run('.p song'),e=>e.userMessage.includes('no Lavalink nodes'));
    f.client.riffy.nodeMap.set('node',{connected:true});
    f.channel.permissionsFor=()=>({has:()=>false});
    await assert.rejects(f.run('.p song'),e=>e.userMessage.includes('Connect'));
    f.channel.permissionsFor=()=>({has:()=>true});
    await f.run('.p song');
    const other={member:{voice:{channel:{id:'other'}},permissions:{has:()=>true}}};
    await assert.rejects(f.run('.p another song',other),e=>e.userMessage.includes('same voice channel'));
    await assert.rejects(f.run('.volume 100',other),e=>e.userMessage.includes('same voice channel'));
});


test('music embeds use pure white and preserve the supplied custom emojis, track info and controls', () => {
    const track={info:{title:'No One Noticed',author:'The Marías',length:180000,artworkUrl:'https://example.com/album.jpg',requester:{username:'Listener'}}};
    const player={position:0,queue:[track],paused:false};
    const state={volume:75,loop:'none',shuffle:false};
    const embed=buildNowPlayingEmbed(track,player,state).toJSON();
    assert.equal(embed.color,0xFFFFFF);
    assert.equal(embed.title,'Now Playing');
    assert.ok(embed.description.includes('No One Noticed'));
    assert.ok(embed.description.includes('The Marías'));
    assert.equal(embed.thumbnail.url,track.info.artworkUrl);
    const text=[embed.description,...embed.fields.map(field=>field.value)].join(' ');
    for (const emoji of Object.values(MUSIC_EMOJIS)) assert.ok(text.includes(emoji),emoji);
    assert.equal(embed.fields.find(field=>field.name==='Progress').value,'0:00 / 3:00');
    assert.equal(buildNowPlayingEmbed(track,{...player,paused:true},state).toJSON().title,'Music Paused');
    assert.equal(buildQueueEmbed([track],track).toJSON().color,0xFFFFFF);
    assert.ok(buildQueueEmbed([track],track).toJSON().description.includes(MUSIC_EMOJIS.whiteHeart));
    assert.equal(musicSuccessEmbed('Skipped','Track skipped.').toJSON().color,0xFFFFFF);
    assert.equal(buildPlayerButtonRows(player,state).flatMap(row=>row.toJSON().components).length,9);
});
