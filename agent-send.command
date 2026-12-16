#!/bin/bash
# The broker agent's live send: the first enquiries queued on the Deal desk ("Ask the agent to send"), through each
# listing's form, in a browser window on this Mac. If a site shows a security check, the window waits 10 minutes for a
# person. Needs BUYER_PROFILE in .env. Writes to logs/agent-send.log.
# The scheduled launch (com.dealdesk.agent-send.plist) runs it in pulses: every 30 minutes from 8am to 8pm, up to 2
# enquiries each time, to different sites, after a random wait of up to 5 minutes so it doesn't run like a clock.
# A one-off launch at a set time (~/Library/LaunchAgents/com.dealdesk.agent-send-once.plist) removes itself after running.
cd "$(dirname "$0")" || exit 1
mkdir -p logs
exec >> logs/agent-send.log 2>&1
echo
echo "==== $(date '+%Y-%m-%d %H:%M') agent send (live)"
if [ -f .env ]; then set -a; . ./.env; set +a; fi
caffeinate -i -w $$ &
if [ -n "$PULSE" ]; then sleep $((RANDOM % 300)); fi
# A Mac that has just woken up may not be online yet (10 Dec: the 10:00 start ran at wake-up and couldn't reach the
# desk). Wait for the desk's database to answer, checking every 30 seconds for up to 10 minutes.
waited=0
until curl -s -m 10 -o /dev/null "${SUPABASE_URL:-https://supabase.com}"; do
  if [ "$waited" -ge 600 ]; then echo "$(date '+%H:%M') still no internet after 10 minutes: nothing sent"; exit 1; fi
  sleep 30; waited=$((waited + 30))
done
AGENT_LIVE=yes .venv/bin/python -m bizbot agent-send --limit "${AGENT_SEND_LIMIT:-2}"
echo "==== $(date '+%H:%M') done"
once=~/Library/LaunchAgents/com.dealdesk.agent-send-once.plist
if [ -f "$once" ]; then
  launchctl bootout "gui/$(id -u)" "$once" 2>/dev/null
  rm -f "$once"
  echo "one-off start removed"
fi
