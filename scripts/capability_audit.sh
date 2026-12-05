#!/usr/bin/env bash
# V1-00 capability audit. Prints each probe command and its real output.
# No secrets are printed: gh auth status output is filtered to the account line.
set -u
run() {
  printf '\n### $ %s\n' "$*"
  bash -c "$*" 2>&1
  printf '[exit %s]\n' "$?"
}
http_probe() { # url [ua]
  local ua="${2:-LiveLens/0.1 (capability audit)}"
  printf '\n### $ curl -sS -o /dev/null -A %q -w "%%{http_code} ttfb=%%{time_starttransfer}s total=%%{time_total}s bytes=%%{size_download}\\n" %s\n' "$ua" "$1"
  curl -sS -o /dev/null -A "$ua" -w 'http_code=%{http_code} ttfb=%{time_starttransfer}s total=%{time_total}s bytes=%{size_download}\n' --max-time 30 "$1" 2>&1
  printf '[exit %s]\n' "$?"
}

printf 'capability audit generated %s\n' "$(date -u +%FT%TZ)"
run 'uname -srm'
run 'grep -E "^(PRETTY_NAME|VERSION_ID)=" /etc/os-release'
run 'nproc; lscpu | grep -E "^(Model name|Thread|Core|Socket)"'
run 'free -m'
run 'df -h / /var/lib/docker'
run 'swapon --show --noheadings'
run 'python3 --version; python3 -c "import sys; print(sys.executable)"; pip3 --version'
run 'node --version; npm --version'
run 'java -version 2>&1 | head -3; javac -version'
run 'git --version'
run 'docker --version; docker compose version; docker info --format "server={{.ServerVersion}} driver={{.Driver}} cpus={{.NCPU}} mem={{.MemTotal}} root={{.DockerRootDir}}"'
run 'gh --version | head -1'
run 'gh auth status 2>&1 | grep -E "account|Token:" | sed -E "s/(Token: ).*/\1<redacted>/"'
run 'gh api rate_limit --jq ".resources.core | \"core_limit=\\(.limit) remaining=\\(.remaining)\""'
run 'git -C /home/geeteshsingh/Downloads/Gnarchify remote -v; git -C /home/geeteshsingh/Downloads/Gnarchify branch --show-current'

printf '\n## Network egress (status + time to first byte)\n'
http_probe https://github.com
http_probe https://pypi.org/simple/
http_probe https://registry.npmjs.org/
http_probe https://registry-1.docker.io/v2/
http_probe https://stream.wikimedia.org/v2/stream/recentchange 'LiveLens/0.1 (capability audit; https://example.invalid/livelens)'
http_probe https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson

printf '\n## Browser automation\n'
run 'command -v google-chrome firefox; google-chrome --version 2>/dev/null'
run 'ls ~/.cache/ms-playwright | head'

printf '\n## Python packaging\n'
run 'python3 -m venv --help >/dev/null && echo "venv module: ok"'
