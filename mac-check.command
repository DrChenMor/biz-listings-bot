#!/bin/bash
# The Mac-only bots, without anyone pressing a button: commercialrealestate, AnyBusiness, businessforsale.com.au and
# the SEEK searches, then the website update and the name finder. Started each evening by
# ~/Library/LaunchAgents/com.dealdesk.mac-check.plist, which opens this file in Terminal (macOS lets Terminal, not
# a background job, read the Desktop). Writes to logs/mac-check.log.
# "Check SEEK and CRE.command" still works for running it by hand.
cd "$(dirname "$0")" || exit 1
mkdir -p logs
exec >> logs/mac-check.log 2>&1
echo
echo "==== $(date '+%Y-%m-%d %H:%M') scheduled Mac check"
if [ -f .env ]; then set -a; . ./.env; set +a; fi
# Keep the Mac awake while this runs, so closing the lid halfway doesn't leave it stuck.
caffeinate -i -w $$ &
# A Mac that has just woken up may not be online yet (6 Dec: every step failed to reach Google). Wait for both Google
# and the website's database to answer, checking every 30 seconds for up to 20 minutes, before starting.
online() {
  curl -s -m 10 -o /dev/null https://oauth2.googleapis.com/ && curl -s -m 10 -o /dev/null "${SUPABASE_URL:-https://supabase.com}"
}
waited=0
until online; do
  if [ "$waited" -ge 1200 ]; then
    echo "$(date '+%H:%M') still no internet after 20 minutes: skipped tonight, the next run is tomorrow at 8pm"
    exit 0
  fi
  [ "$waited" -eq 0 ] && echo "$(date '+%H:%M') no internet yet, waiting for it"
  sleep 30
  waited=$((waited + 30))
done
[ "$waited" -gt 0 ] && echo "$(date '+%H:%M') online after waiting $((waited / 60)) min $((waited % 60)) s"
.venv/bin/python -m bizbot run --store sheet --source commercialrealestate --limit 150
.venv/bin/python -m bizbot run --store sheet --source anybusiness --source businessforsale --limit 60
.venv/bin/python -m bizbot seek --store sheet
.venv/bin/python -m bizbot sync-db
.venv/bin/python -m bizbot names
echo "==== $(date '+%H:%M') done"
