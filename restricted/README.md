# Restricted Socket Mode relay

Use one existing personal Grok Bot in a single Slack channel. A designated
user must start each message with an explicit app mention, even in a thread.
This opt-in entry point uses Grackle's config parser and admission filter
with Slack Bolt. The regular CLI and its setup workflow are independent.

## Create the app and routine

1. Open [Slack apps](https://api.slack.com/apps), choose Create New App →
   From a manifest and select your workspace. Use [manifest.yaml](manifest.yaml).
   Keep Socket Mode enabled and token rotation disabled. Under Incoming
   Webhooks, enable the switch manually. Install the app and authorize an
   incoming webhook for just your test channel. Invite the app there.
2. In your existing personal Grok Bot, paste [routine.txt](routine.txt).
   Supply the Slack incoming webhook URL only through Grok's secure card.
   Review the routine and its [webhook settings](https://docs.grok.com/grok-bot/routine-triggers).
   The bridge needs the Grok trigger URL and key. The Slack reply URL stays
   in Grok. Never paste secrets into messages, issue reports or Git.
3. Copy [profile.example.json](profile.example.json) to `pilot.json`. Set
   `team` to the workspace ID, `channel` to the channel ID, `user` to the
   approved member ID and `name` to the app name. Leave `peers` empty.
   Use a private deployment directory per bot and a unique Compose project
   name per instance. Run only one bridge per Slack app.

## Install and verify

Use a Linux Docker host with Compose v2, Python 3, Bash and UID 1000.
Run from this directory on the host. The build copies a fixed list of
source files from the checkout and installs the locked runtime dependencies.

```sh
./prepare.sh
./smoke.sh
./setup.py
```

The first two commands build the image and run network-disabled fixtures.
The interactive setup script prompts for all five values with echo off.
It checks formats, atomically replaces `access/.env` with mode 0600, then
offers to recreate this service. The container reads that file directly
through a read-only directory mount. No secret is set in Compose environment
variables or image layers. Restrict host and backup access. The file is
plaintext and remains readable by the deployment user, Docker and root.

| Setting | Where to get it |
| --- | --- |
| SLACK_APP_ID | Slack app → Basic Information → App ID |
| SLACK_APP_TOKEN | Basic Information → App-Level Tokens → Generate Token with only connections:write (static xapp token) |
| SLACK_BOT_TOKEN | OAuth & Permissions → Bot User OAuth Token (xoxb) after installation |
| GROK_WEBHOOK_URL | Grok routine → Webhook → POST to or URL, copy the full HTTPS address, including `https://api2.cursor.sh/automations/webhook/<uuid>` when shown |
| GROK_WEBHOOK_KEY | Same routine → Webhook → Key, without the Bearer prefix |

Run `docker compose exec -T bridge cat /tmp/alive`. Expect `connected`.
A missing credentials file starts the container in `standby`. Re-run setup
to rotate credentials. Run `./setup.py --resume` to keep the three saved
Slack settings and replace only the Grok webhook URL and key. Declining immediate activation still saves the file
for the next start. Use `docker compose stop bridge` to stop new requests.
Pause the routine and revoke its Slack webhook separately to stop replies.

Test one mention, one unmentioned follow-up and one mentioned follow-up in
the original thread. Expect two replies, both threaded. Another member's
mention must produce no Grok run. Confirm that a marker in earlier channel
history is absent from the routine input. Keep the pilot nonconfidential.

## Boundaries

Only the submitted text, thread timestamp, event kind and bot flag are
forwarded. Message text can itself contain sensitive information. No Slack
history, file downloads, member lookup or DM subscriptions are required.
The bridge drops edits, files, extra mentions and messages over 3,000 UTF-8
bytes. It records timestamps and peer flags for duplicate and rate checks.
At most ten claims are allowed in a rolling hour. An uncertain request
consumes its claim and is never retried automatically.

Slack limits the reply webhook to the chosen channel. Anyone holding that
URL can post there. Thread placement, response contents, tool restraint
and a single reply depend on the routine. A successful trigger response
does not prove that a reply was sent. Never interpret a reply as authorization.

Optional peer support checks an explicit user, app and bot ID triple per
peer. One peer turn is allowed after a designated user's mention in the
same thread. A peer cannot reset that allowance. The supplied routine
rejects peer events. Review its instructions and test loop handling before
enabling any peer. A peer request adds its user ID to the payload.
