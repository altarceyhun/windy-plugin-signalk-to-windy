# SignalK to Windy

See your boat live on the Windy map.

This Windy plugin reads your boat's instruments from a **Signal K** server and shows them on
[Windy.com](https://www.windy.com) and in the Windy app, on top of the weather forecast.

![SignalK to Windy](src/screenshot.jpg)

## What you get
- **Your boat on the map**: a yellow boat that points where you are heading, with your track behind it.
- **Wind and current arrows**: true wind (blue) and current (green) next to the boat.
- **Data strip**: a small bar by Windy's timeline with speed, course, heading, wind and current.
  It stays on the map when you close the plugin.
- **Follow boat**: a button on the strip keeps the map centred on your boat.
- **Forecast vs measured**: compares the wind Windy forecasts at your position with the wind your boat measures.
- **Route start → boat**: when Windy's route planner is open, one tap moves the first point of
  your route to where the boat is now.
- **Connection lost warning**: if no data arrives for 15 seconds, the dot on the strip turns red
  and the plugin keeps trying to reconnect.

## What you need
- A [Signal K](https://signalk.org) server on the boat (for example on a Raspberry Pi) that receives
  your GPS, compass and wind data.
- Your phone or computer on the same network (the boat's Wi-Fi).

## How to use it
1. Open the plugin from the Windy menu.
2. Enter your Signal K address, for example:
   `ws://192.168.1.50:3000/signalk/v1/stream?subscribe=none`
   (put your own server's IP address in place of `192.168.1.50`).
3. Tap **Connect**. The boat appears on the map.

The plugin remembers the address. After you restart Windy, open the plugin from the menu once and it
connects again.

## If it does not connect
- **Signal K security**: if security is on in Signal K, turn on *Server → Security →
  Allow Readonly Access*. The plugin only reads data and does not log in.
- **Browser on a computer**: windy.com is a secure (https) page, so some browsers block a plain
  `ws://` address. The Windy app on the phone does not have this problem. In a browser you can turn
  on SSL in Signal K and use `wss://<ip>:3443/signalk/v1/stream?subscribe=none` instead (open
  `https://<ip>:3443` once and accept the certificate first).

## For developers
```
npm install
npm start
```
Then open https://www.windy.com/developer-mode and load `https://localhost:9999/plugin.js`.
New versions are published with the `publish-plugin` GitHub workflow (needs the `WINDY_API_KEY` secret).
