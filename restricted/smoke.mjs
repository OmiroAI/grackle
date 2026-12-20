// Run via smoke.sh in a disposable, network-disabled container only.
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { App, SocketModeReceiver } from '@slack/bolt';
import { WebClient } from '@slack/web-api';
const profile = JSON.parse(readFileSync('pilot.json'));
const expected = process.stdout.write.bind(process.stdout);
const reject = () => {expected('smoke failed\n');process.exit(1);};
const ts=(Date.now()/1000).toFixed(6);
let posts=0;
WebClient.prototype.apiCall=async function(method) {
  assert.equal(method,'auth.test');
  return {ok:true,team_id:profile.team,user_id:'USYNTH',bot_id:'BSYNTH'};
};
global.fetch=async (url,opts)=>{
  assert.equal(url,'https://api2.cursor.sh/automations/webhook/00000000-0000-5000-8000-000000000001');
  assert.deepEqual(JSON.parse(opts.body),{kind:'mention',from_bot:false,thread_ts:ts,text:'synthetic'});
  posts++;
  return new Response('',{status:200});
};
const init=App.prototype.init;
let app;
App.prototype.init=async function(){app=this;return init.call(this);};
SocketModeReceiver.prototype.start=async function(){
  this.client.emit('connected');
  const event={user:profile.user,channel:profile.channel,ts,text:'<@USYNTH> synthetic',type:'app_mention'};
  const body={type:'event_callback',api_app_id:'ATEST',team_id:profile.team,event,event_id:'EvTEST'};
  for(const e of [{...event,user:'UOTHER'},event,event]) {
    await app.processEvent({body:{...body,event:e},ack:async()=>{}});
  }
  setTimeout(()=>{
    try {
      assert.equal(posts,1);
      assert.equal(readFileSync('/tmp/alive','utf8'),'connected\n');
      expected('Offline startup, auth, Bolt delivery, rejection and replay OK\n');
      process.exit(0);
    } catch {reject();}
  },150);
};
setTimeout(reject,5000);
await import('./main.mjs');
