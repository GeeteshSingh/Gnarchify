# Capability audit evidence — 2026-12-06

Host: opstree-Latitude-3410 (paired device, user geeteshsingh). Command: `bash scripts/capability_audit.sh`. Raw output below is verbatim.
capability audit generated 2026-12-05T20:04:00Z

### $ uname -srm
Linux 6.8.0-151-generic x86_64
[exit 0]

### $ grep -E "^(PRETTY_NAME|VERSION_ID)=" /etc/os-release
PRETTY_NAME="Ubuntu 24.04.5 LTS"
VERSION_ID="24.04"
[exit 0]

### $ nproc; lscpu | grep -E "^(Model name|Thread|Core|Socket)"
8
Model name:                              Intel(R) Core(TM) i5-10310U CPU @ 1.70GHz
Thread(s) per core:                      2
Core(s) per socket:                      4
Socket(s):                               1
[exit 0]

### $ free -m
               total        used        free      shared  buff/cache   available
Mem:           15752        8452        2990         630        5272        7300
Swap:           8191        3442        4749
[exit 0]

### $ df -h / /var/lib/docker
Filesystem      Size  Used Avail Use% Mounted on
/dev/nvme0n1p2  457G  207G  228G  48% /
/dev/nvme0n1p2  457G  207G  228G  48% /
[exit 0]

### $ swapon --show --noheadings
/swapfile file   8G 3.4G   -2
[exit 0]

### $ python3 --version; python3 -c "import sys; print(sys.executable)"; pip3 --version
Python 3.12.3
/usr/bin/python3
pip 24.0 from /usr/lib/python3/dist-packages/pip (python 3.12)
[exit 0]

### $ node --version; npm --version
v22.23.1
12.0.2
[exit 0]

### $ java -version 2>&1 | head -3; javac -version
openjdk version "21.0.13.1" 2026-11-17
OpenJDK Runtime Environment (build 21.0.13.1+2-1-24.04.1-Ubuntu)
OpenJDK 64-Bit Server VM (build 21.0.13.1+2-1-24.04.1-Ubuntu, mixed mode, sharing)
javac 21.0.13.1
[exit 0]

### $ git --version
git version 2.43.0
[exit 0]

### $ docker --version; docker compose version; docker info --format "server={{.ServerVersion}} driver={{.Driver}} cpus={{.NCPU}} mem={{.MemTotal}} root={{.DockerRootDir}}"
Docker version 29.1.3, build 29.1.3-0ubuntu3~24.04.2
Docker Compose version 2.40.3+ds1-0ubuntu1~24.04.1
server=29.1.3 driver=overlay2 cpus=8 mem=16518012928 root=/var/lib/docker
[exit 0]

### $ gh --version | head -1
gh version 2.45.0 (2025-07-18 Ubuntu 2.45.0-1ubuntu0.3)
[exit 0]

### $ gh auth status 2>&1 | grep -E "account|Token:" | sed -E "s/(Token: ).*/\1<redacted>/"
  ✓ Logged in to github.com account GeeteshSingh (keyring)
  - Active account: true
  - Token: <redacted>
[exit 0]

### $ gh api rate_limit --jq ".resources.core | \"core_limit=\\(.limit) remaining=\\(.remaining)\""
core_limit=5000 remaining=4997
[exit 0]

### $ git -C /home/geeteshsingh/Downloads/Gnarchify remote -v; git -C /home/geeteshsingh/Downloads/Gnarchify branch --show-current
master
[exit 0]

## Network egress (status + time to first byte)

### $ curl -sS -o /dev/null -A LiveLens/0.1\ \(capability\ audit\) -w "%{http_code} ttfb=%{time_starttransfer}s total=%{time_total}s bytes=%{size_download}\n" https://github.com
http_code=200 ttfb=0.270468s total=0.889353s bytes=539470
[exit 0]

### $ curl -sS -o /dev/null -A LiveLens/0.1\ \(capability\ audit\) -w "%{http_code} ttfb=%{time_starttransfer}s total=%{time_total}s bytes=%{size_download}\n" https://pypi.org/simple/
http_code=200 ttfb=0.069401s total=12.084488s bytes=49510420
[exit 0]

### $ curl -sS -o /dev/null -A LiveLens/0.1\ \(capability\ audit\) -w "%{http_code} ttfb=%{time_starttransfer}s total=%{time_total}s bytes=%{size_download}\n" https://registry.npmjs.org/
http_code=200 ttfb=0.051851s total=0.051912s bytes=2
[exit 0]

### $ curl -sS -o /dev/null -A LiveLens/0.1\ \(capability\ audit\) -w "%{http_code} ttfb=%{time_starttransfer}s total=%{time_total}s bytes=%{size_download}\n" https://registry-1.docker.io/v2/
http_code=401 ttfb=0.900116s total=0.900158s bytes=87
[exit 0]

### $ curl -sS -o /dev/null -A LiveLens/0.1\ \(capability\ audit\;\ https://example.invalid/livelens\) -w "%{http_code} ttfb=%{time_starttransfer}s total=%{time_total}s bytes=%{size_download}\n" https://stream.wikimedia.org/v2/stream/recentchange
curl: (28) Operation timed out after 30000 milliseconds with 1732900 bytes received
http_code=200 ttfb=1.168483s total=30.000259s bytes=1732900
[exit 28]

### $ curl -sS -o /dev/null -A LiveLens/0.1\ \(capability\ audit\) -w "%{http_code} ttfb=%{time_starttransfer}s total=%{time_total}s bytes=%{size_download}\n" https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson
http_code=200 ttfb=0.580443s total=0.580502s bytes=6681
[exit 0]

## Browser automation

### $ command -v google-chrome firefox; google-chrome --version 2>/dev/null
/usr/bin/google-chrome
/usr/bin/firefox
Google Chrome 154.0.8037.57 
[exit 0]

### $ ls ~/.cache/ms-playwright | head
chromium-1248
chromium-1255
chromium_headless_shell-1248
chromium_headless_shell-1255
ffmpeg-1013
firefox-1555
firefox-1572
webkit-2370
webkit-2388
[exit 0]

## Python packaging

### $ python3 -m venv --help >/dev/null && echo "venv module: ok"
venv module: ok
[exit 0]
