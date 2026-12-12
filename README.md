# Faultline

**Did two agencies independently report the same earthquake?**

Faultline compares USGS and EMSC earthquake records, shows how reports change between captures, and places nearby NASA hazard observations on the same map.

[**Download the browser edition**](https://github.com/rehanjafar/osint/releases/latest/download/Faultline.zip) · [How matching works](docs/methods.md) · [Build and refresh](docs/development.md)

Extract the ZIP and open **index.html** in a modern browser. Keep the files together. The first visit includes a four-step tour, available again under **Quick tour**. All three views work offline with the included snapshot.

![Faultline dashboard with a Pacific-centred event map, replay timeline and evidence from both catalogues](docs/overview.jpg)

## Follow one event

Search the event log for **Reykjanes Ridge**. On 12 December 2026, two captures about 18 minutes apart recorded a change in the evidence.

| First capture · 15:59 UTC | Second capture · 16:17 UTC |
| --- | --- |
| EMSC credited GSRAS. The USGS feed did not yet include this event. | EMSC credited NEIC. USGS added event `us7000u5uz` at the same coordinates as the revised EMSC record. |

Open **Revisions** and search for `20261212_0000168` to inspect the EMSC edits. The dashboard now marks the pair **Shared origin likely**. Counting the two listings as independent confirmation would overstate the evidence.

## Explore the snapshot

- **Overview** compares 95 USGS earthquakes against 500 EMSC reports. Reduce the radius from 80 km to 5 km and watch the unpaired count rise from 2 to 65.
- **Hazard signals** places 140 NASA observations alongside the earthquake catalogue. Three fall within 500 km and 72 hours of a listed quake. Proximity alone cannot explain a cause.
- **Revisions** separates newly listed and removed events from field-level corrections. Replay follows earthquake origin times. The captures show when a change was observed.

The download contains a dated snapshot. It does not provide emergency alerts or refresh automatically.
