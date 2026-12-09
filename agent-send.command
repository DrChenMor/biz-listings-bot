#!/bin/bash
# The broker agent's live send: the first enquiries queued on the Deal desk ("Ask the agent to send"), through each
# listing's form, in a browser window on this Mac. If a site shows a security check, the window waits 10 minutes for a
# person. Needs BUYER_PROFILE in .env. Writes to logs/agent-send.log.
# A one-off launch at a set time (~/Library/LaunchAgents/com.dealdesk.agent-send-once.plist) removes itself after running.
cd "$(dirname "$0")" || exit 1
mkdir -p logs
exec >> logs/agent-send.log 2>&1
echo
echo "==== $(date '+%Y-%m-%d %H:%M') agent send (live)"
if [ -f .env ]; then set -a; . ./.env; set +a; fi
caffeinate -i -w $$ &
AGENT_LIVE=yes .venv/bin/python -m bizbot agent-send --limit "${AGENT_SEND_LIMIT:-2}"
echo "==== $(date '+%H:%M') done"
once=~/Library/LaunchAgents/com.dealdesk.agent-send-once.plist
if [ -f "$once" ]; then
  launchctl bootout "gui/$(id -u)" "$once" 2>/dev/null
  rm -f "$once"
  echo "one-off start removed"
fi
