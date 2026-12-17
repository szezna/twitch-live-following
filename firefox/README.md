# Twitch Live Following Only for Firefox

This is the Firefox build of the extension. It has the same functionality as
the Chromium build: it hides offline followed channels, groups live channels by
category, shows Twitch-wide category viewer totals, sorts channels by viewer
count, displays viewer trends and refresh time, and can send live alerts.

The JavaScript and UI assets are copied from the Chromium build. Firefox's
WebExtensions implementation supports the `chrome.*` callback APIs used by
those files. The Firefox-specific manifest uses a Manifest V3 background
script, which Firefox runs as an event page.

## Temporary install in Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**.
3. Select `manifest.json` from this `firefox` directory.
4. Open or reload Twitch.

A temporary add-on is removed when Firefox restarts. For permanent use, package
and sign this directory through addons.mozilla.org.

The extension queries Twitch's GraphQL endpoint using followed channel login
names and visible category names to look up stream status and viewer totals.
Firefox's built-in data collection consent requires Firefox 140 or newer for
this build.

## Usage

Click the extension button to change live-only filtering, category grouping,
live alerts, viewer trend arrows, refresh-time display, and category ordering.
Open Twitch once after enabling alerts so the extension can sync followed
channels. Click a notification to open that stream.
