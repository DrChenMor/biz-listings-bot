#!/bin/bash
# One scheduled pulse of the enquiry sender (see agent-send.command): waits a random few minutes first.
#
# Catching up after the Mac was off (away, 17 Dec): launchd doesn't run jobs missed while a Mac is shut down, and the
# Mac-only site check runs only at 8pm. So if the last full check finished over 22 hours ago, the pulse starts it now,
# in its own Terminal window, before 7pm (the 8pm run is close enough after that). mac-check.command keeps to one run
# at a time. The enquiries waiting in the queue need nothing special: each pulse sends the next few, oldest first.
cd "$(dirname "$0")" || exit 1
last=logs/mac-check.last
[ -f "$last" ] || last=logs/mac-check.log  # before the first stamp: when the check last wrote anything
if [ "$(date +%H)" -lt 19 ] && { [ ! -f "$last" ] || [ -z "$(find "$last" -maxdepth 0 -mmin -1320)" ]; }; then
  echo "$(date '+%Y-%m-%d %H:%M') the Mac check last finished over 22 hours ago: starting it now" >> logs/agent-send.log
  CATCH_UP=yes open -g -a Terminal "$PWD/mac-check-catch-up.command"
fi
PULSE=yes exec "$PWD/agent-send.command"
