import { parseConfig } from '../src/config.ts';
import { shouldForward } from '../src/relay.ts';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';

export function config(profile, secrets) {
  const get = key => {
    const value = secrets[key];
    if (typeof value !== 'string' || !value || /\s/.test(value)) throw Error('secret');
    return value;
  };
  const raw = get('GROK_WEBHOOK_URL');
  const cursorRoutine = /^https:\/\/api2\.cursor\.sh\/automations\/webhook\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(raw);
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash ||
      (!cursorRoutine && !/(^|\.)(grok\.com|x\.ai)$/.test(url.hostname)) || url.pathname === '/') throw Error('origin');
  const appId = get('SLACK_APP_ID');
  const appToken = get('SLACK_APP_TOKEN');
  if (!/^A[A-Z0-9]+$/.test(appId) || !appToken.startsWith('xapp-') ||
      !/^U[A-Z0-9]+$/.test(profile.user) || !/^C[A-Z0-9]+$/.test(profile.channel) ||
      !/^T[A-Z0-9]+$/.test(profile.team)) throw Error('identity');
  const [bot] = parseConfig([{name: profile.name, allowedUsers: [profile.user],
    slackBotToken: get('SLACK_BOT_TOKEN'), slackAppToken: appToken,
    webhookUrl: url.href, webhookKey: get('GROK_WEBHOOK_KEY'), allowBots:false, listen:false}]);
  const peers = profile.peers ?? [];
  if (!Array.isArray(peers) || peers.some(p => !/^U[A-Z0-9]+$/.test(p.user) ||
      !/^A[A-Z0-9]+$/.test(p.app) || !/^B[A-Z0-9]+$/.test(p.bot) ||
      p.user === profile.user || p.app === appId)) throw Error('peer');
  return {bot, profile, appId};
}

// The pilot admits only direct human mentions. The optional peer list starts empty. Do not call the upstream history/DM handlers.
export function payload({bot,profile,appId}, self, body) {
  const e = body?.event;
  if (body?.type !== 'event_callback' || body.team_id !== profile.team ||
      body.api_app_id !== appId || body.is_ext_shared_channel || e?.type !== 'app_mention' ||
      e.channel !== profile.channel || !e.user || e.user === self ||
      (e.team && e.team !== profile.team) || e.edited || e.files || e.hidden) return;
  const peer = (profile.peers ?? []).find(p => p.user === e.user && p.bot === e.bot_id &&
    p.app === (e.app_id ?? e.bot_profile?.app_id) && (!e.bot_profile?.app_id || e.bot_profile.app_id === p.app));
  if (peer) {
    if (!e.thread_ts || e.thread_ts === e.ts || (e.subtype && e.subtype !== 'bot_message')) return;
  } else if (e.user !== profile.user || e.bot_id || e.bot_profile || e.app_id || e.subtype ||
             !shouldForward(bot,e,'mention')) return;
  const root = e.thread_ts ?? e.ts;
  const ts = /^\d{10}\.\d{6}$/;
  if (typeof root !== 'string' || !ts.test(root) || typeof e.ts !== 'string' ||
      !ts.test(e.ts) || root > e.ts || typeof e.text !== 'string') return;
  const mention = '<@' + self + '>';
  if (!e.text.trimStart().startsWith(mention)) return;
  const text = e.text.trimStart().slice(mention.length).trim();
  if (!text || Buffer.byteLength(text) > 3000 || /<[@#!]|\b(?:xox[a-z]-|xapp-|hooks\.slack\.com\/services\/)/i.test(text)) return;
  return {kind:'mention', from_bot:Boolean(peer), ...(peer ? {peer:peer.user} : {}), thread_ts:root, text};
}

// Record timestamps before dispatch. An uncertain POST must never be replayed automatically.
export function claim(ts, file, now = Date.now(), data = {}) {
  const age = now - Number(ts)*1000;
  if (!Number.isFinite(age) || age > 300000 || age < -30000) return false;
  let recent = [];
  try { recent = JSON.parse(readFileSync(file,'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  recent = recent.filter(r => now - Number(r.ts)*1000 < 3600000);
  if (recent.some(r=>r.ts===ts) || recent.length >= 10) return false;
  const root = data.thread_ts ?? ts;
  // One peer request per human turn across all peers. Old deliveries cannot reopen a turn.
  const last = recent.filter(r=>r.root===root).at(-1);
  if ((last && last.ts >= ts) || (data.from_bot && (!last || last.peer))) return false;
  recent.push({ts,root,peer:Boolean(data.from_bot)});
  writeFileSync(file+'.new', JSON.stringify(recent), {mode:0o600});
  renameSync(file+'.new',file);
  return true;
}

export async function dispatch(bot,data,post = fetch) {
  const result = await post(bot.webhookUrl, {method:'POST', redirect:'error',
    headers:{authorization:'Bearer '+bot.webhookKey,'content-type':'application/json'},
    signal:AbortSignal.timeout(15000), body:JSON.stringify(data)});
  await result.body?.cancel();
  return result.status === 200;
}
