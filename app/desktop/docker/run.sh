#!/bin/sh
# Runs a command in the build container (docker/Dockerfile), as the user of the computer and in the folder app/:
#
#   desktop/docker/run.sh                                 a shell
#   desktop/docker/run.sh npm run build:desktop           .deb and AppImage in desktop/bundle/
#   desktop/docker/run.sh npm run test:desktop            the built app in a real web view
#   desktop/docker/run.sh sh -c 'cd desktop/src-tauri && cargo test'
#
# The first run builds the image. BASE picks another Ubuntu, e.g. BASE=ubuntu:26.04, to test the finished binary with a
# newer WebKitGTK.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
base=${BASE:-ubuntu:22.04}
image=dyadox-desktop-build:${base#*:}
docker image inspect "$image" >/dev/null 2>&1 ||
  docker build --build-arg BASE="$base" --build-arg UID="$(id -u)" --build-arg GID="$(id -g)" -t "$image" "$here"
tty=; [ -t 0 ] && [ -t 1 ] && tty=-t
# --init: ends browsers left over by a test. No network of the computer, no display of the computer.
# /small is a disk the tests can fill up.
exec docker run --rm --init -i $tty --shm-size=1g --tmpfs /small:size=1m,mode=1777 -e DYADOX_SMALL_DISK=/small \
  -v "$repo:/work" -v dyadox-desktop-cargo:/cache -w /work/app \
  -e CI -e DYADOX_TIMING "$image" "${@:-bash}"
