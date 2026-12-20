import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { App, SocketModeReceiver } from '@slack/bolt';
import { config, payload, claim, dispatch } from './policy.mjs';

const profile={team:'TTEST',user:'UJ',channel:'CLAB',name:'test'};
const values={SLACK_APP_TOKEN:'xapp-test',SLACK_BOT_TOKEN:'xoxb-test',
  SLACK_APP_ID:'ATEST',GROK_WEBHOOK_URL:'https://grok.com/example',GROK_WEBHOOK_KEY:'fixture'};
const c=config(profile, values);
const event={type:'app_mention',user:'UJ',channel:'CLAB',text:'<@UBOT> test',ts:'1781123456.000002'};
const msg={type:'event_callback',api_app_id:'ATEST',team_id:'TTEST',event};
const check=(change={},outer={})=>payload(c,'UBOT',{...msg,...outer,event:{...event,...change}});
test('Socket Mode receiver constructs without opening a port',()=>{
  const receiver=new SocketModeReceiver({appToken:c.bot.slackAppToken});
  new App({receiver,token:c.bot.slackBotToken,deferInitialization:true});
  assert.ok(receiver.client);
});
test('root and explicit thread mention only, minimal data',()=>{
  assert.deepEqual(check(),{kind:'mention',from_bot:false,thread_ts:event.ts,text:'test'});
  assert.equal(check({thread_ts:'1781123400.000001'}).thread_ts,'1781123400.000001');
});
test('reject peers, impersonation, unmentioned replies, DMs, edits, files and cross-boundary events',()=>{
  for (const input of [{user:'UA'},{user:'UBOT'},{user:'UPEERB'},{user:'UPEERA'},
    {bot_id:'B1'},{bot_profile:{}},{app_id:'A1'},{type:'message'},{text:'unmentioned',thread_ts:event.ts},
    {channel:'COTHER'},{channel:'D123'},{subtype:'bot_message'},{edited:{}},{files:[{}]},
    {team:'T2'},{text:'<@UBOT> <@UOTHER> go'},{text:'<@UBOT> xoxb-test'},
    {text:'<@UBOT> '+ 'x'.repeat(3001)},{thread_ts:'bad'}]) assert.equal(check(input),undefined);
  for(const o of [{is_ext_shared_channel:true},{api_app_id:'ABAD'},{team_id:'T2'}]) assert.equal(check({},o),undefined);
});
test('no redirects, Slack tokens or context in webhook request',async()=>{
  let n=0;
  const mock=async(url,opt)=>{
    n++;
    assert.equal(opt.redirect,'error');
    assert.deepEqual(JSON.parse(opt.body),check());
    assert.equal(opt.headers.authorization,'Bearer fixture');
    return new Response('redacted',{status:429});
  };
  assert.equal(await dispatch(c.bot,check(),mock),false);
  assert.equal(n,1);
  assert.throws(()=>config(profile,{...values,SLACK_APP_ID:undefined}));
  assert.throws(()=>config(profile,{...values,GROK_WEBHOOK_URL:'https://grok.com.example.org/test'}));
});
test('persistent deduplication and hourly limit',()=>{
  const file=mkdtempSync('/tmp/check-')+'/claims';
  const now=Number(event.ts)*1000;
  assert.ok(claim(event.ts,file,now));
  assert.equal(claim(event.ts,file,now),false);
  for(let i=1;i<10;i++) assert.ok(claim('1781123456.00001'+i,file,now));
  assert.equal(claim('1781123456.000020',file,now),false);
  assert.equal(claim(event.ts,file,now+3600001),false);
});
test('future peer needs all identifiers and a recent human turn',()=>{
  const peer={user:'UPEER',bot:'BPEER',app:'APEER'};
  const enabled=config({...profile,peers:[peer]},values);
  const reply={...event,thread_ts:event.ts,ts:'1781123456.000003',user:peer.user,bot_id:peer.bot,app_id:peer.app};
  const data=payload(enabled,'UBOT',{...msg,event:reply});
  assert.ok(data.from_bot);
  assert.equal(payload(c,'UBOT',{...msg,event:reply}),undefined);
  assert.equal(payload(enabled,'UBOT',{...msg,event:{...reply,bot_id:'BOTHER'}}),undefined);
  const f=mkdtempSync('/tmp/check-')+'/claims', now=Number(event.ts)*1000;
  assert.equal(claim(reply.ts,f,now,data),false);
  assert.ok(claim(event.ts,f,now,check()));
  assert.ok(claim(reply.ts,f,now,data));
  assert.equal(claim('1781123456.000004',f,now,data),false);
  assert.ok(claim('1781123456.000005',f,now,check()));
  assert.ok(claim('1781123456.000006',f,now,data));
});
test('allow the native Cursor routine URL only on its exact host and path',()=>{
  const good='https://api2.cursor.sh/automations/webhook/00000000-0000-5000-8000-000000000001';
  const parse=url=>config(profile,{...values,GROK_WEBHOOK_URL:url}).bot.webhookUrl;
  assert.equal(parse(good),good);
  for(const bad of [good.replace('https:', 'http:'),good.replace('api2.', 'api.'),
    good.replace('.sh/', '.sh.example.org/'),good.replace('.sh/', '.sh:8888/'),
    good.replace('automations','other'),good+'?key=test',good+'#fragment',good+'/extra',
    good.slice(0,-1),good.replace('api2.', 'test@api2.')]) assert.throws(()=>parse(bad));
});
