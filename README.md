# SignalK to Windy (windy-plugin-signalk-to-windy)

A Windy.com plugin that shows live boat data from a **Signal K** server on the Windy map:
position, SOG, COG, heading, apparent wind and true wind (TWS/TWD). On the map it draws a
yellow boat icon (rotated by heading/COG), a blue true-wind arrow, and the boat's track.

## Why a WebSocket and not TCP 10110?
Browsers and the Windy mobile app cannot open raw TCP sockets. Signal K already parses the
NMEA 0183 data (which it also publishes on TCP `10110`) and serves the same values as JSON on
its WebSocket stream. The plugin connects to that stream:

```
ws://localhost:3000/signalk/v1/stream?subscribe=none
```

This is the default, for a Signal K server on the same computer. If Signal K runs on another
machine (e.g. a Raspberry Pi on the boat), enter its address in the plugin, such as
`ws://192.168.1.50:3000/signalk/v1/stream?subscribe=none`. The address is stored in `localStorage`.

## Signal K settings
- If Security is on: under *Server → Security*, turn on **Allow Readonly Access**
  (the plugin does not log in).
- If no true wind is received, it is calculated from apparent wind plus SOG and heading
  (shown with `*` in the table).

## ws:// vs wss:// (important)
windy.com is HTTPS. Browsers may block a `ws://` connection to a local-network IP from an
HTTPS page (mixed content). If the error message appears:
1. Turn on SSL in Signal K (the default HTTPS port is `3443`).
2. Open `https://<signalk-ip>:3443` once in the browser and accept the certificate.
3. Change the address in the plugin to `wss://<signalk-ip>:3443/signalk/v1/stream?subscribe=none`.

In the mobile app it is hard to accept a self-signed certificate. A long-term fix is a real
certificate (Let's Encrypt, or a Cloudflare Tunnel / Tailscale Funnel).

## Development
```
npm install
npm start
```
1. Open https://localhost:9999/plugin.js once and accept the certificate.
2. At https://www.windy.com/developer-mode, load the plugin from `https://localhost:9999/plugin.js`.

## Publishing (needed for mobile)
1. Get a *Windy Plugins* key from https://api.windy.com/keys.
2. Push this folder to a GitHub repo and add the key as the
   `Settings → Secrets → Actions` secret **`WINDY_API_KEY`**.
3. In the Actions tab, run the **publish-plugin** workflow; the install URL appears in the log.
4. Install from that URL in the Windy mobile app as well (`private: true` keeps it out of the gallery).
Raise the `version` in `src/pluginConfig.ts` for every new release.
