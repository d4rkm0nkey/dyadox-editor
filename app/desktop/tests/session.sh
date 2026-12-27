#!/bin/sh
# Runs a command on a display and a session bus of its own, with a window manager: nothing appears on the screen of the
# computer and no running Dyadox is asked.
exec dbus-run-session -- xvfb-run -a -s '-screen 0 1280x900x24 -nolisten tcp' sh -c 'openbox >/dev/null 2>&1 & exec "$@"' sh "$@"
