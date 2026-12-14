import {test} from 'node:test';
import assert from 'node:assert/strict';
import {heroRoster,resolveHero} from '../src/services/farm/heroRoster.js';
import {heroes,boostPrice} from '../src/services/farm/lordPricing.js';
import {rating} from '../src/services/farm/farmBalance.js';

test('released heroes share one roster across farm and boost commands',()=>{
 assert.equal(resolveHero('Vanguard','dracula'),'Dracula');
 assert.equal(resolveHero('Duelist','Dracula'),null);
 assert.equal(resolveHero('Strategist','Dracula'),null);
 assert.equal(heroes.length,56);
 assert.equal(heroes.filter(h=>h==='Dracula').length,1);
 assert.deepEqual(heroes,[...new Set(Object.values(heroRoster).flat())].sort((a,b)=>a.localeCompare(b)));
 assert.equal(heroRoster.Vanguard.includes('The Hood'),true);
 assert.equal(heroRoster.Strategist.includes('Nightcrawler'),true);
 assert.equal(boostPrice('Dracula',0,4),50);
 assert.deepEqual(rating({hero:'Dracula',role:'Vanguard'}),{index:0,value:600,label:'600 HP'});
});
