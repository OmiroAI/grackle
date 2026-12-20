#!/usr/bin/env python3
"""Create a dedicated restricted bridge configuration from a private terminal."""

import argparse
import getpass
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import warnings
from urllib.parse import urlsplit


def webhook(value):
    if re.fullmatch(
        r"https://api2\.cursor\.sh/automations/webhook/"
        r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", value
    ):
        return True
    u = urlsplit(value)
    return (
        u.scheme == "https"
        and re.fullmatch(r"(?:[a-z0-9-]+\.)*(?:grok\.com|x\.ai)", u.netloc)
        and u.path not in ("", "/")
        and not u.fragment
    )


FIELDS = [
    ("SLACK_APP_ID", "Slack app → Settings → Basic Information → App ID.",
     lambda x: re.fullmatch(r"A[A-Z0-9]+", x)),
    ("SLACK_APP_TOKEN", "Basic Information → App-Level Tokens → Generate Token. "
     "Add connections:write only. Use a static xapp- token.",
     lambda x: x.startswith("xapp-") and len(x) > 5),
    ("SLACK_BOT_TOKEN", "Install the Slack app, then OAuth & Permissions → "
     "Bot User OAuth Token (xoxb-).", lambda x: x.startswith("xoxb-") and len(x) > 5),
    ("GROK_WEBHOOK_URL", "Existing personal Grok Bot → Routines → your webhook routine "
     "→ Webhook → POST to / URL. Use the full Grok URL, including api2.cursor.sh/automations/webhook/ when shown.", webhook),
    ("GROK_WEBHOOK_KEY", "Same routine → Webhook → Key. Copy only the raw key, "
     "without the word Bearer.", lambda x: x.lower() != "bearer"),
]


def saved_slack(dest):
    if dest.is_symlink() or not dest.is_file():
        sys.exit("No saved settings. Finish the original setup and choose n at activation.")
    stat = dest.stat()
    if stat.st_uid != os.getuid() or stat.st_mode & 0o077:
        sys.exit("Expected owner-only settings.")
    lines = dest.read_bytes().splitlines(keepends=True)
    if len(lines) != len(FIELDS) or any(
        not line.startswith((key + "='").encode()) or not line.endswith(b"'\n")
        for line, (key, _, _) in zip(lines, FIELDS)
    ):
        sys.exit("Unexpected file layout. Nothing changed.")
    return lines[:3], (stat.st_ino, stat.st_mtime_ns)


def configure():
    parser = argparse.ArgumentParser()
    parser.add_argument("--resume", action="store_true",
                        help="Preserve saved Slack entries and replace only the Grok URL and key.")
    args = parser.parse_args()
    if not sys.stdin.isatty() or not sys.stderr.isatty():
        sys.exit("Use a private interactive terminal. For SSH, use ssh -t.")
    warnings.simplefilter("error", getpass.GetPassWarning)
    os.chdir(Path(__file__).resolve().parent)
    if os.getuid() != 1000:
        sys.exit("Run as the deployment user (UID 1000). Do not use sudo.")
    if not Path("pilot.json").is_file():
        sys.exit("Create pilot.json from profile.example.json and set your IDs first.")
    os.umask(0o077)
    for folder in (Path("access"), Path("state")):
        if folder.is_symlink():
            sys.exit("Expected a local directory.")
        folder.mkdir(exist_ok=True)
        folder.chmod(0o700)
    dest = Path("access/.env")
    if args.resume:
        slack, original = saved_slack(dest)
        print("Keeping all three Slack settings. Enter the real Grok URL and raw key.")
    elif dest.exists() and input("Replace all five existing settings? Type REPLACE: ") != "REPLACE":
        return
    if not args.resume:
        print("Open https://api.slack.com/apps and select your dedicated app.")
    print("The Slack incoming webhook belongs in Grok's masked secret card only.")
    lines = []
    for key, hint, validate in (FIELDS[3:] if args.resume else FIELDS):
        print("\n" + hint)
        while True:
            value = getpass.getpass(key + " (hidden): ")
            if not value:
                sys.exit("Cancelled. No settings saved.")
            if value in ("https://grok.com/placeholder", "placeholder"):
                print("Enter the actual routine value.")
                continue
            try:
                if re.fullmatch(r"[!-~]+", value) and "'" not in value and validate(value):
                    break
            except ValueError:
                pass
            print("Unexpected format. Check the field and try again, or press Enter to cancel.")
        lines.append(f"{key}='{value}'\n")
    if args.resume:
        stat = dest.stat()
        if (stat.st_ino, stat.st_mtime_ns) != original:
            sys.exit("Settings changed while entering values. Nothing saved.")
    with tempfile.NamedTemporaryFile(mode="wb", dir=dest.parent, delete=False) as f:
        try:
            if args.resume:
                f.writelines(slack)
            f.write("".join(lines).encode())
            f.flush()
            os.fsync(f.fileno())
            os.replace(f.name, dest)
        finally:
            Path(f.name).unlink(missing_ok=True)
    print("Saved access/.env with owner-only permissions. Values were checked for format only.")
    if input("Start or recreate this bridge now? [y/N] ").lower() == "y":
        subprocess.run(["docker","compose","up","-d","--no-deps","--force-recreate",
                        "--wait","--wait-timeout","90","bridge"],check=True)
        subprocess.run(["docker","compose","exec","-T","bridge","cat","/tmp/alive"],check=True)
    else:
        print("The new settings will take effect at the next container start.")


if __name__ == "__main__":
    try:
        configure()
    except (KeyboardInterrupt, EOFError):
        sys.exit("\nInterrupted.")
