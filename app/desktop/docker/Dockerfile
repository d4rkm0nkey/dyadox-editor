# Everything needed to build and test the desktop app without installing anything on the computer itself.
# See docker/run.sh. Ubuntu 22.04 on purpose: the binary then runs on every system with glibc 2.35 or newer
# (Ubuntu 22.04+, Debian 12+, Fedora 36+). WebKitGTK 4.1 comes with its updates and is current.
# The WebDriver has another name on newer systems; 22.04 knows that name too, but has no candidate to install.
ARG BASE=ubuntu:22.04
FROM ${BASE}

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential curl wget file ca-certificates git pkg-config xz-utils desktop-file-utils patchelf \
      libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libssl-dev libxdo-dev libayatana-appindicator3-dev \
      xdg-utils dbus dbus-x11 gvfs \
      xvfb xauth xdotool openbox imagemagick x11-utils wmctrl xclip \
      $(apt-cache policy webkitgtk-webdriver | grep -q 'Candidate: [0-9]' && echo webkitgtk-webdriver || echo webkit2gtk-driver) \
      fonts-dejavu-core fonts-noto-color-emoji libgl1-mesa-dri procps vim-tiny \
    && rm -rf /var/lib/apt/lists/*

ARG NODE_VERSION=24.13.0
RUN curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz" | tar -xJ -C /usr/local --strip-components=1

ENV RUSTUP_HOME=/opt/rust CARGO_HOME=/opt/cargo PATH=/opt/cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
ARG RUST_VERSION=stable
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --no-modify-path --profile minimal --component rustfmt,clippy --default-toolchain ${RUST_VERSION} \
    && cargo install --locked --version 2.2.0 --root /usr/local tauri-driver \
    && rm -rf /opt/cargo/registry

# The user of the computer, so the working copy gets no files of root. The cache of Cargo and of the bundler are volumes.
ARG UID=1000
ARG GID=1000
RUN (getent group ${GID} || groupadd -g ${GID} build) && useradd -m -o -u ${UID} -g ${GID} -s /bin/bash build \
    && mkdir -p /cache/cargo /cache/target /cache/xdg && chown -R ${UID}:${GID} /cache /opt/cargo
ENV CARGO_HOME=/cache/cargo CARGO_TARGET_DIR=/cache/target XDG_CACHE_HOME=/cache/xdg
USER build
WORKDIR /work
