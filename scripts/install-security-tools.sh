#!/usr/bin/env bash
set -euo pipefail
tool=${1:?Supply gitleaks or trivy}
case "$(uname -m)" in x86_64) arch=amd64;; aarch64|arm64) arch=arm64;; *) exit 2;; esac
case "$tool:$arch" in
  gitleaks:amd64) url=https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz; checksum=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb;;
  gitleaks:arm64) url=https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_arm64.tar.gz; checksum=e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080;;
  trivy:amd64) url=https://github.com/aquasecurity/trivy/releases/download/v0.77.0/trivy_0.77.0_Linux-64bit.tar.gz; checksum=c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6;;
  trivy:arm64) url=https://github.com/aquasecurity/trivy/releases/download/v0.77.0/trivy_0.77.0_Linux-ARM64.tar.gz; checksum=fd74c0251b136a68532f1cdbe38c3a52c2da1b4f11b0b81f643babfbc36ca595;;
  *) exit 2;;
esac
directory=${CART_SECURITY_TOOLS_DIR:-${RUNNER_TEMP:-$(mktemp -d)}/cart-security-tools}
mkdir -p "$directory"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
curl --fail --silent --show-error --location --retry 2 "$url" -o "$scratch/tool.tar.gz"
printf "%s  %s\n" "$checksum" "$scratch/tool.tar.gz" | sha256sum -c - >/dev/null
tar -xzf "$scratch/tool.tar.gz" -C "$scratch" "$tool"
install -m 755 "$scratch/$tool" "$directory/$tool"
if [[ -n "${GITHUB_PATH:-}" ]]; then printf "%s\n" "$directory" >> "$GITHUB_PATH"; fi
printf "%s\n" "$directory/$tool"
