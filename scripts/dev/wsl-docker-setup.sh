#!/usr/bin/env bash
# One-time: Docker Engine inside WSL Ubuntu, for the local Supabase stack (`supabase start`).
# Run from Windows:  wsl -d Ubuntu -u root -- bash /d/Coding/SwoleMCP/scripts/dev/wsl-docker-setup.sh <linux-user>
# Steps follow https://docs.docker.com/engine/install/ubuntu/ (apt repository),
# https://docs.docker.com/engine/install/linux-postinstall/ and https://learn.microsoft.com/en-us/windows/wsl/systemd
set -euo pipefail
USER_NAME="${1:?pass your WSL user name}"

# systemd, so dockerd starts with the distro
if ! grep -q '^systemd=true' /etc/wsl.conf 2>/dev/null; then
  printf '\n[boot]\nsystemd=true\n' >> /etc/wsl.conf
  echo "Enabled systemd in /etc/wsl.conf"
fi

apt-get update
apt-get install -y ca-certificates curl
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
tee /etc/apt/sources.list.d/docker.sources >/dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# run docker without sudo (note: the docker group is root-equivalent)
groupadd -f docker
usermod -aG docker "$USER_NAME"

echo
echo "Done. Now run in PowerShell:  wsl --shutdown   (then any wsl command restarts it with systemd + docker)"
