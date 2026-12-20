import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { statSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { App, LogLevel, SocketModeReceiver } from '@slack/bolt';
import { config, payload, claim, dispatch } from './policy.mjs';

function status(value) { writeFileSync('/tmp/alive',value+'\n'); }
function fail() { console.error('bridge initialization or runtime failed'); process.exit(1); }
process.on('uncaughtException',fail);
process.on('unhandledRejection',fail);

async function start() {
  if (!existsSync('/access/.env')) {
    const idle = () => status('standby');
    idle();
    console.log('standby: no credentials, no socket');
    setInterval(idle,30000);
    return;
  }
  const profile = JSON.parse(readFileSync('pilot.json','utf8'));
  const path = '/access/.env';
  const stat = statSync(path);
  if (!stat.isFile() || (stat.mode & 0o077) !== 0 || stat.uid !== process.getuid()) throw Error('permissions');
  const settings = config(profile, parseEnv(readFileSync(path,'utf8')));
  const {bot} = settings;
  const receiver = new SocketModeReceiver({appToken:bot.slackAppToken,logLevel:LogLevel.ERROR});
  const app = new App({receiver,token:bot.slackBotToken,deferInitialization:true,logLevel:LogLevel.ERROR});
  // Suppress SDK diagnostics which can contain payloads, headers or request URLs.
  const log = console.log.bind(console);
  console.log = console.warn = console.error = console.info = console.debug = () => {};
  app.error(async () => log('Slack handler failed'));
  await app.init();
  const identity = await app.client.auth.test();
  if (!identity.ok || identity.team_id !== profile.team || !identity.bot_id ||
      !/^U[A-Z0-9]+$/.test(identity.user_id) || identity.user_id === profile.user) throw Error('account');
  app.event('app_mention', async ({body}) => {
    const data = payload(settings,identity.user_id,body);
    if (!data) return;
    if (!claim(body.event.ts,'/state/claims.json',Date.now(),data)) return log('duplicate, stale or over limit');
    try { log(await dispatch(bot,data) ? 'webhook accepted' : 'webhook refused'); }
    catch { log('delivery uncertain, no retry'); }
  });
  let connected = false;
  receiver.client.on('connected', () => {connected = true; status('connected');});
  for (const event of ['reconnecting','disconnected']) {
    receiver.client.on(event, () => {connected = false; status('reconnecting');});
  }
  await app.start();
  const report = () => status(connected ? 'connected' : 'reconnecting');
  report();
  setInterval(report,30000);
  process.once('SIGTERM', async () => { await app.stop(); process.exit(0); });
}
start().catch(fail);
