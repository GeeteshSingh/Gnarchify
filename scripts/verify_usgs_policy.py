"""Capture bounded excerpts from official USGS documentation, not event payloads."""

import re
from urllib.request import urlopen


def text(url):
    with urlopen(url, timeout=20) as response:
        data = response.read(2 * 1024 * 1024 + 1)
    if len(data) > 2 * 1024 * 1024:
        raise RuntimeError("documentation response exceeded cap")
    return " ".join(re.sub(r"<[^>]+>", " ", data.decode("utf-8")).split())


def main():
    feed_url = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php"
    terms_url = "https://earthquake.usgs.gov/data/comcat/data-eventterms.php"
    feed = text(feed_url)
    terms = text(terms_url)
    first = re.search(r"Past Hour Updated every minute\.", feed)
    second = re.search(r"updated Data Type Long Integer Description Time when the event was most recently updated\. Times are reported in milliseconds since the epoch", terms)
    if not first or not second:
        raise RuntimeError("USGS documentation wording changed")
    print(f"source={feed_url}\n{first.group(0)}")
    print(f"source={terms_url}\n{second.group(0)}")
    print("No numeric hard request-rate limit was established from these pages; 60 seconds is our conservative policy, not a provider guarantee.")


if __name__ == "__main__":
    main()
