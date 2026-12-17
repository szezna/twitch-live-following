# Twitch Live Following Only

A small Chromium Manifest V3 extension that hides offline followed-channel
cards and groups live channel cards by their Twitch category in the Followed
Channels section of the left sidebar. Each group shows the category's total
Twitch-wide viewers, not just viewers watching followed channels. Recommended
channels stay in Twitch's original section.
Within each category, followed channels are ordered by their displayed live
viewer count, highest first; cards without a readable count appear at the end.
Each grouped row shows an up, down, or steady arrow with the viewer-count change
since the previous check. Trends appear after a second count check and can be
turned off in the extension popup.
The grouped list can also show its last refresh time above the category groups;
toggle it in the extension popup.
Hover a grouped channel row to see its current stream title.

## Install in Chromium

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select the `twitch-live-following-chromium` directory.
4. Click the extension’s **Reload** button on the extensions page, then reload any open Twitch tab.

Use the extension button to turn live-only filtering or category grouping on
and off. Click a category name to open its Twitch directory page; use the
chevron to collapse or expand that category's streamers. The collapse animation respects the system's
reduced-motion setting. Choose **Custom** in the popup to drag category headers
into your preferred order (or use Alt+Up/Down while a category header is focused); choose
**Alphabetical (A–Z)** to sort them automatically. Category ordering and popup
settings sync via Chromium extension storage. Enable **Live alerts** in the
popup to receive a desktop notification when a followed streamer goes live.
Open Twitch once after enabling alerts so the extension can sync your followed
channels. Alerts are checked about once a minute while Chromium is running;
click a notification to open the stream.

## Notes

Twitch can change its page markup or its internal GraphQL endpoint. The
extension reads category labels from the sidebar and requests the total viewer
count from Twitch's web GraphQL endpoint, refreshing totals every two minutes.
That endpoint is not part of Twitch's officially supported public API, so the
count lookup may need updates if Twitch changes it. If a lookup fails, the
group remains visible with an unavailable count. Cards without a live-status
marker are hidden while live-only filtering is enabled.
