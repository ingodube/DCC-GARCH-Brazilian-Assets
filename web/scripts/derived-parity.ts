import {readFileSync} from 'node:fs';
import {simulate,holdings,correlations} from '../src/insights';
import type {CoreData,ScenarioFamily} from '../src/types';
const input=JSON.parse(readFileSync(process.argv[2],'utf8')) as {core:CoreData;families:ScenarioFamily[];covariance:number[]};
console.log(JSON.stringify({simulations:input.families.map(f=>input.core.models.flatMap(m=>[input.core.dates[0],input.core.dates[22],input.core.dates[102],input.core.dates.at(-1)!].map(start=>{const {daily,...r}=simulate(input.core,f,m,start,100000);return {...r,first_cost:daily[0].transaction_cost};}))),classes:holdings(input.core,input.families[0],'DCC-GARCH').map(r=>r.classes),correlation:correlations(input.covariance,input.core.assets.length,[0,1,2,3,4,5])}));
