#!/bin/bash
# One scheduled pulse of the enquiry sender (see agent-send.command): waits a random few minutes first.
PULSE=yes exec "$(dirname "$0")/agent-send.command"
