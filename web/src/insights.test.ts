// @vitest-environment jsdom
import {describe,it,expect} from 'vitest';
import raw from '../public/data/core.json';
import type {CoreData} from './types';
import {holdings,simulate,correlations,leaders,shareUrl,readShare,appliedConfig,DEFAULT_ASSETS} from './insights';
const core=raw as unknown as CoreData, family=core.default_family;
describe('derived portfolio analytics',()=>{
 it('reconciles first-day entry with net wealth, including exactly one initial cost',()=>{
  for(const m of core.models){const r=simulate(core,family,m,core.dates[0],100000);expect(r.final_value).toBeCloseTo(100000*family.results[m].daily.at(-1)!.wealth,5);expect(r.daily[0].transaction_cost).toBeCloseTo(family.results[m].daily[0].transaction_cost,10);}
 });
 it('includes initial capital in drawdown and scales money linearly',()=>{
  const a=simulate(core,family,'DCC-GARCH',core.dates[40],100000),b=simulate(core,family,'DCC-GARCH',core.dates[40],200000);
  expect(b.final_value).toBeCloseTo(2*a.final_value,7);expect(b.max_drawdown).toBe(a.max_drawdown);expect(b.max_drawdown_amount).toBeCloseTo(2*a.max_drawdown_amount,7);
  expect(()=>simulate(core,family,'DCC-GARCH','2024-01-01',100)).toThrow();
 });
 it('reconstructs drift with class weights adding to 100% every day',()=>{
  const rows=holdings(core,family,'Markowitz');for(const r of rows)expect(r.classes.reduce((a,b)=>a+b,0)).toBeCloseTo(1,9);
  expect(rows[1].weights).not.toEqual(rows[0].weights);
 });
 it('normalizes covariance and recognizes rounded Sharpe ties',()=>{
  expect(correlations([4,3,3,9],2,[0,1])).toEqual([[1,.5],[.5,1]]);
  expect(leaders(family,'sharpe_cdi',1).sort()).toEqual(['DCC-GARCH','aDCC-EGARCH'].sort());
 });
 it('shares only explicit applied state and rejects unknown versions',()=>{
  const config=appliedConfig(family);
  expect(config.class_caps).toEqual(core.class_caps);
  const url=shareUrl(location.href,'en','risk',config,{amount:100000,start:core.dates[0],model:'DCC-GARCH',assets:DEFAULT_ASSETS,step:0});
  history.replaceState({},'',url);expect(readShare(core)).toMatchObject({config,page:'configuration',legacyDate:false});
  const legacy=new URL(url);legacy.searchParams.set('v','1');legacy.searchParams.set('view',JSON.stringify({amount:500,start:core.dates[30],model:'DCC-GARCH',assets:DEFAULT_ASSETS,step:0}));history.replaceState({},'',legacy);expect(readShare(core)).toMatchObject({page:'configuration',legacyDate:true,view:{start:core.dates[0],amount:500}});
  history.replaceState({},'','?v=9');expect(readShare(core)).toEqual({error:true});history.replaceState({},'','/');
 });
});
