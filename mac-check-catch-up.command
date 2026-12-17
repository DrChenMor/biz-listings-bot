#!/bin/bash
# The Mac-only site check, started by a sender pulse when the 8pm run was missed (the Mac was off): see
# agent-send-pulse.command. The same run as mac-check.command, marked as a catch-up in logs/mac-check.log.
CATCH_UP=yes exec "$(dirname "$0")/mac-check.command"
