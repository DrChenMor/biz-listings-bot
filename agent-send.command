#!/bin/bash
# The broker agent's live send: every enquiry queued on the Deal desk, through each listing's form, in a browser window
# on this Mac. If a site shows a security check, the window waits 10 minutes for a
# person. Needs BUYER_PROFILE in .env. Writes to logs/agent-send.log.
# The scheduled launch (com.dealdesk.agent-send.plist) runs it in pulses, every 30 minutes from 8am to 8pm. Each pulse
# sends all that's waiting and then watches the queue until the next one, so a new enquiry goes within seconds.
# A one-off launch at a set time (~/Library/LaunchAgents/com.dealdesk.agent-send-once.plist) removes itself after running.
cd "$(dirname "$0")" || exit 1
mkdir -p logs
exec >> logs/agent-send.log 2>&1
echo
echo "==== $(date '+%Y-%m-%d %H:%M') agent send (live)"
if [ -f .env ]; then set -a; . ./.env; set +a; fi
caffeinate -i -t 660 &  # while it waits for the internet; the Sender keeps the Mac awake itself while it's sending
if [ -n "$PULSE" ]; then export AGENT_SEND_WATCH=28; sleep $((RANDOM % 15)); fi
# A Mac that has just woken up may not be online yet (10 Dec: the 10:00 start ran at wake-up and couldn't reach the
# desk). Wait for the desk's database to answer, checking every 30 seconds for up to 10 minutes.
waited=0
until curl -s -m 10 -o /dev/null "${SUPABASE_URL:-https://supabase.com}"; do
  if [ "$waited" -ge 600 ]; then echo "$(date '+%H:%M') still no internet after 10 minutes: nothing sent"; exit 1; fi
  sleep 30; waited=$((waited + 30))
done
AGENT_LIVE=yes .venv/bin/python -m bizbot agent-send ${AGENT_SEND_LIMIT:+--limit "$AGENT_SEND_LIMIT"}
echo "==== $(date '+%H:%M') done"
once=~/Library/LaunchAgents/com.dealdesk.agent-send-once.plist
if [ -f "$once" ]; then
  launchctl bootout "gui/$(id -u)" "$once" 2>/dev/null
  rm -f "$once"
  echo "one-off start removed"
fi
