/**
 * The tracking session lives at module level, so the connection, the boat on the map and the
 * data strip by the timeline stay when the plugin panel is closed. Only "Disconnect" ends it.
 */
import bcast from '@windy/broadcast';
import { map } from '@windy/map';
import { isMobile } from '@windy/rootScope';
import { get, writable } from 'svelte/store';

import { startForecast, stopForecast, updateForecastPosition } from './forecast';
import config from './pluginConfig';
import { lastRoute, startRouteAtBoat, startRouteWatch, stopRouteWatch } from './route';
import { connectSignalK } from './signalk';
import type { BoatData, Status } from './signalk';
import Strip from './Strip.svelte';

// ---------- Settings (saved in localStorage, kept on every change) ----------

export interface Settings {
    url: string;
    follow: boolean;
    /** Connect automatically when the plugin opens (off after a manual Disconnect) */
    autoConnect: boolean;
}

const STORAGE_KEY = 'windy-plugin-signalk-to-windy-settings';
/** Settings saved under the plugin's earlier name (TCP to Windy), moved once to the new key */
const OLD_STORAGE_KEY = 'windy-plugin-tcp-to-windy-settings';
const old = localStorage.getItem(OLD_STORAGE_KEY);
if (old !== null) {
    if (localStorage.getItem(STORAGE_KEY) === null) localStorage.setItem(STORAGE_KEY, old);
    localStorage.removeItem(OLD_STORAGE_KEY);
}
localStorage.removeItem('windy-plugin-tcp-to-windy-url');
const DEFAULTS: Settings = {
    url: 'ws://localhost:3000/signalk/v1/stream?subscribe=none',
    follow: false,
    autoConnect: true,
};

const loadSettings = (): Settings => {
    try {
        return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') };
    } catch {
        return { ...DEFAULTS };
    }
};

export const settings = writable<Settings>(loadSettings());
settings.subscribe(s => localStorage.setItem(STORAGE_KEY, JSON.stringify(s)));

// ---------- Live state ----------

export const boat = writable<BoatData>({});
export const status = writable<Status>('disconnected');
export const errorText = writable('');
export const connected = writable(false);

let conn: { close: () => void } | undefined;
let strip: Strip | undefined;
let stripHost: HTMLElement | undefined;

// ---------- Map layers ----------

/** The map is redrawn at most this often; Signal K sends many deltas per second */
const MAP_UPDATE_MS = 1000;
const UI_UPDATE_MS = 500;
let lastUiUpdate = 0;
/** A new track point only after this many metres, so GPS jitter at anchor adds nothing */
const TRACK_MIN_M = 10;
const MAX_TRACK = 500;
/** Weaker currents are not drawn: at anchor the calculated drift is mostly noise */
const CURRENT_MIN_KN = 0.1;

let marker: L.Marker | undefined;
let markerHtml = '';
let track: L.Polyline | undefined;
let trackPoints: [number, number][] = [];
let lastMapUpdate = 0;
let viewSet = false;

const distanceM = (a: [number, number], b: [number, number]) => {
    const r = Math.PI / 180;
    const dLat = (b[0] - a[0]) * r;
    const dLon = (b[1] - a[1]) * r;
    const h =
        Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
};

/** Boat shape rotated to heading (or COG), with a true-wind arrow coming from TWD. */
const iconHtml = (d: BoatData) => {
    // Rounded so the HTML (and the DOM) only changes when something visible changes
    const rot = Math.round(d.hdg ?? d.cog ?? 0);
    let wind = '';
    if (d.twd !== undefined) {
        wind = `
            <div style="position:absolute;left:0;top:0;width:80px;height:80px;transform:rotate(${Math.round(d.twd / 2) * 2}deg)">
                <svg viewBox="0 0 80 80" width="80" height="80">
                    <line x1="40" y1="2" x2="40" y2="24" stroke="#4fc3f7" stroke-width="3"/>
                    <path d="M33 20 L40 30 L47 20 Z" fill="#4fc3f7"/>
                </svg>
            </div>
            <div style="position:absolute;left:62px;top:0;color:#fff;font:bold 12px sans-serif;text-shadow:0 0 3px #000,0 0 3px #000;white-space:nowrap">
                ${d.tws !== undefined ? d.tws.toFixed(0) + ' kn' : ''}
            </div>`;
    }
    let current = '';
    if (d.set !== undefined && d.drift !== undefined && d.drift >= CURRENT_MIN_KN) {
        // Green arrow from the boat towards where the water flows (set), with the drift in knots
        current = `
            <div style="position:absolute;left:0;top:0;width:80px;height:80px;transform:rotate(${Math.round(d.set / 2) * 2}deg)">
                <svg viewBox="0 0 80 80" width="80" height="80">
                    <line x1="40" y1="40" x2="40" y2="10" stroke="#69f0ae" stroke-width="3"/>
                    <path d="M34 13 L40 3 L46 13 Z" fill="#69f0ae"/>
                </svg>
            </div>
            <div style="position:absolute;left:-26px;top:58px;color:#69f0ae;font:bold 11px sans-serif;text-shadow:0 0 3px #000,0 0 3px #000;white-space:nowrap">
                ${d.drift.toFixed(1)} kn
            </div>`;
    }
    return `<div style="position:relative;width:80px;height:80px;pointer-events:none">
        ${current}
        ${wind}
        <svg viewBox="0 0 24 24" width="28" height="28"
             style="position:absolute;left:26px;top:26px;transform:rotate(${rot}deg)">
            <path d="M12 1 C17 8 17.5 14 16 23 L8 23 C6.5 14 7 8 12 1 Z" fill="#ffd600" stroke="#000" stroke-width="1.2"/>
        </svg>
    </div>`;
};

/** Pans only when the boat leaves the middle of the map, never on every update. */
const followBoat = (ll: [number, number], force = false) => {
    const p = map.latLngToContainerPoint(ll);
    const size = map.getSize();
    const outside =
        p.x < size.x * 0.25 || p.x > size.x * 0.75 || p.y < size.y * 0.25 || p.y > size.y * 0.75;
    if (force || outside) map.panTo(ll);
};

const updateMap = (d: BoatData) => {
    if (d.lat === undefined || d.lon === undefined) return;
    const ll: [number, number] = [d.lat, d.lon];
    updateForecastPosition(d.lat, d.lon);
    const html = iconHtml(d);

    if (!marker) {
        marker = new L.Marker(ll, {
            icon: new L.DivIcon({ html, className: '', iconSize: [80, 80], iconAnchor: [40, 40] }),
            interactive: false,
        }).addTo(map);
        markerHtml = html;
    } else {
        marker.setLatLng(ll);
        if (html !== markerHtml) {
            // Updating the existing element is far cheaper than setIcon(), which rebuilds it
            const el = marker.getElement();
            if (el) el.innerHTML = html;
            markerHtml = html;
        }
    }

    const last = trackPoints[trackPoints.length - 1];
    if (!last || distanceM(last, ll) >= TRACK_MIN_M) {
        trackPoints.push(ll);
        if (trackPoints.length > MAX_TRACK) trackPoints.shift();
        if (trackPoints.length >= 2) {
            if (!track) {
                track = new L.Polyline(trackPoints.slice(), {
                    color: '#ffd600',
                    weight: 2,
                    opacity: 0.8,
                    interactive: false,
                }).addTo(map);
            } else {
                track.setLatLngs(trackPoints.slice());
            }
        }
    }

    if (!viewSet) {
        // Once, when the first position arrives: show the boat without changing the zoom
        viewSet = true;
        map.panTo(ll);
    } else if (get(settings).follow) {
        followBoat(ll);
    }
};

const removeMapLayers = () => {
    if (marker) map.removeLayer(marker);
    if (track) map.removeLayer(track);
    marker = undefined;
    markerHtml = '';
    track = undefined;
    trackPoints = [];
    viewSet = false;
};

/** Turning "Follow" on centres the boat at once. */
let prevFollow = get(settings).follow;
settings.subscribe(s => {
    const turnedOn = s.follow && !prevFollow;
    prevFollow = s.follow;
    const d = get(boat);
    if (turnedOn && marker && d.lat !== undefined && d.lon !== undefined) {
        followBoat([d.lat, d.lon], true);
    }
});

// ---------- Data strip under the timeline ----------

export const openPanel = () => bcast.emit('rqstOpen', config.name as never);

/** Desktop strip height above the bottom edge when Windy's timeline can't be found */
const STRIP_BOTTOM_PX = 62;
/** Desktop strip: distance from the left edge, gap to Windy's elements, narrowest useful width */
const LEFT_PX = 10;
const GAP_PX = 6;
const MIN_WIDTH_PX = 200;
/** Phone: step when scanning the strip's band for Windy's buttons */
const SCAN_STEP_PX = 6;
const MAP_SELECTOR = '.maplibregl-map, .leaflet-container, #map-container';

/** The map itself (or the bare page): not an obstacle for the strip */
const isMapOrPage = (e: Element) =>
    e === document.body || e === document.documentElement || !!e.closest(MAP_SELECTOR);

/**
 * The highest time bubble on screen. There is one per timeline: the main one, and the route
 * planner's while it is open. The main one then stays "visible" but under the planner's pane, so
 * a bubble only counts when what is on top at its centre is its own timeline or the map (the
 * bubble itself may not be hit: on phones it ignores touches) and the strip is ignored.
 */
const topBubble = (host: HTMLElement): { el: HTMLElement; top: number } | undefined => {
    let best: { el: HTMLElement; top: number } | undefined;
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('.timecode'))) {
        // The visible bubble is ".box" inside it (".timecode" itself is 0×0 in the route planner)
        const r = (el.querySelector<HTMLElement>('.box') ?? el).getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || r.top <= 0 || r.bottom > innerHeight) continue;
        const onTop = document
            .elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2)
            .find(e => !host.contains(e));
        const timeline = el.parentElement;
        const uncovered = !onTop || timeline?.contains(onTop) || !!onTop.closest(MAP_SELECTOR);
        if (uncovered && (!best || r.top < best.top)) best = { el, top: r.top };
    }
    return best;
};

const mountStrip = () => {
    if (strip) return;
    // The strip sits just above the timeline's time bubble (see the fit functions below). On a
    // phone it starts in Windy's slot below the timeline, the fallback when no bubble is found.
    const slot = isMobile
        ? document.querySelector<HTMLElement>('[data-plugin="bottom-below-controls-mobile"]')
        : null;
    stripHost = document.createElement('div');
    stripHost.className = isMobile ? 'skw-strip-host skw-strip-host--mobile' : 'skw-strip-host skw-strip-host--desktop';
    if (!slot) {
        stripHost.style.cssText = isMobile
            ? 'position:fixed;left:0;right:0;bottom:0;z-index:20'
            : `position:fixed;left:${LEFT_PX}px;bottom:${STRIP_BOTTOM_PX}px;z-index:20;max-width:calc(100vw - 360px)`;
    }
    (slot ?? document.body).appendChild(stripHost);
    strip = new Strip({ target: stripHost, props: { mobile: isMobile } });

    if (isMobile && slot) {
        // The slot below the main timeline is mostly hidden in Windy's iPhone app, and the route
        // planner covers it: the strip floats just above the highest time bubble on screen. The
        // slot is only used when no bubble is found.
        const fitMobile = () => {
            if (!stripHost) return;
            const host = stripHost;
            const bubble = topBubble(host);
            if (bubble) {
                const floating = host.parentElement === document.body;
                // Windy's buttons on the right (menu, layers...) can be level with the strip: keep
                // the strip to their left. Scans the right half of the strip's band for anything
                // on top that is not the map (uses last second's position; it settles in a tick).
                let right = innerWidth;
                if (floating) {
                    const r = host.getBoundingClientRect();
                    for (const y of [r.top + 2, (r.top + r.bottom) / 2, r.bottom - 2]) {
                        for (let x = innerWidth / 2; x < right; x += SCAN_STEP_PX) {
                            const onTop = document.elementsFromPoint(x, y).find(e => !host.contains(e));
                            if (onTop && !isMapOrPage(onTop)) {
                                right = x;
                                break;
                            }
                        }
                    }
                } else {
                    document.body.appendChild(host);
                }
                const rightGap = right < innerWidth ? Math.round(innerWidth - right + GAP_PX) : 0;
                host.style.cssText =
                    `position:fixed;left:0;right:${rightGap}px;z-index:20;` +
                    `bottom:${Math.round(innerHeight - bubble.top + GAP_PX)}px`;
            } else if (host.parentElement !== slot) {
                host.style.cssText = '';
                slot.appendChild(host);
            }
        };
        fitMobile();
        fitTimer = setInterval(fitMobile, 1000);
    }

    if (!isMobile) {
        // Windy moves the timeline up when a bottom pane opens (e.g. the route planner) and its
        // map controls (right bottom) left when a right pane opens: keep the strip just above the
        // timeline's time bubble and to the left of the controls
        const fit = () => {
            if (!stripHost) return;
            const host = stripHost;
            const top = topBubble(host)?.top;
            let bottom = top ? innerHeight - top + GAP_PX : STRIP_BOTTOM_PX;

            const box = (selector: string) => {
                const r = document.querySelector<HTMLElement>(selector)?.getBoundingClientRect();
                return r && r.width > 0 && r.height > 0 ? r : undefined;
            };
            // Right edge: the open right pane (e.g. this plugin's panel)
            const pane = box('.plugin-rhpane.open');
            let right = pane && pane.left > 0 ? pane.left : innerWidth;

            // Map controls (right bottom; hidden while the route planner is open). In a narrow
            // window they leave no room on their left: then the strip goes above them
            const controls = box('[data-plugin="rhbottom"]');
            if (controls && controls.top < innerHeight) {
                if (controls.left - LEFT_PX - GAP_PX >= MIN_WIDTH_PX) right = Math.min(right, controls.left);
                else bottom = Math.max(bottom, innerHeight - controls.top + GAP_PX);
            }

            // Menu and layer buttons (right top) reach down to the strip when the route planner
            // has pushed it up. Some of them stick out of their container on the left, so look at
            // the buttons themselves that are level with the strip
            const stripBottom = innerHeight - bottom;
            const stripTop = stripBottom - host.offsetHeight;
            const menu = document.querySelector<HTMLElement>('[data-plugin="rhpane-top"]');
            for (const el of Array.from(menu?.querySelectorAll<HTMLElement>('*') ?? [])) {
                const r = el.getBoundingClientRect();
                if (r.width <= 0 || r.height <= 0 || r.bottom <= stripTop || r.top >= stripBottom) continue;
                if (r.left - LEFT_PX - GAP_PX >= MIN_WIDTH_PX) right = Math.min(right, r.left);
            }

            host.style.bottom = `${Math.round(bottom)}px`;
            host.style.maxWidth = `${Math.round(Math.max(MIN_WIDTH_PX, right - LEFT_PX - 2 * GAP_PX))}px`;
        };
        fit();
        fitTimer = setInterval(fit, 1000);
    }
};

let fitTimer: ReturnType<typeof setInterval> | undefined;

const unmountStrip = () => {
    if (fitTimer) clearInterval(fitTimer);
    fitTimer = undefined;
    strip?.$destroy();
    strip = undefined;
    stripHost?.remove();
    stripHost = undefined;
};

// ---------- Start / stop ----------

/**
 * Reloading the plugin (developer mode, or a new version) loads a second copy of this module
 * while the first one keeps its connection, boat and strip. The newest copy stops the older one.
 */
const GLOBAL_STOP = '__windyPluginSignalkToWindyStop';
const stopPreviousCopy = () => {
    const w = window as unknown as Record<string, (() => void) | undefined>;
    const previous = w[GLOBAL_STOP];
    if (previous && previous !== stop) previous();
    w[GLOBAL_STOP] = stop;
    // A strip left behind by a copy that could not be stopped
    document.querySelectorAll('.skw-strip-host').forEach(e => e.remove());
};

export const start = () => {
    if (conn) return;
    stopPreviousCopy();
    const { url } = get(settings);
    errorText.set('');
    connected.set(true);
    mountStrip();
    startForecast();
    startRouteWatch();
    conn = connectSignalK(
        url.trim(),
        d => {
            latest = d;
            const now = Date.now();
            // Signal K sends ~15 deltas a second: the panel and the strip only need 2 updates a second
            if (now - lastUiUpdate >= UI_UPDATE_MS) {
                lastUiUpdate = now;
                boat.set(d);
            }
            if (now - lastMapUpdate >= MAP_UPDATE_MS) {
                lastMapUpdate = now;
                updateMap(d);
            }
        },
        (s, detail) => {
            status.set(s);
            if (s === 'error') errorText.set(detail ?? '');
            if (s === 'connected') errorText.set('');
        },
    );
};

export const stop = () => {
    conn?.close();
    conn = undefined;
    connected.set(false);
    removeMapLayers();
    unmountStrip();
    stopForecast();
    stopRouteWatch();
    latest = {};
    boat.set({});
};

/** The newest data, not throttled like `boat` */
let latest: BoatData = {};

/**
 * Puts the start of Windy's route (open now, or the last one seen) on the boat.
 * Returns an error text, or '' when done.
 */
export const moveRouteStartToBoat = (): string => {
    if (latest.lat === undefined || latest.lon === undefined) return 'No boat position yet.';
    return startRouteAtBoat(latest.lat, latest.lon, get(lastRoute))
        ? ''
        : 'No route: open one in Windy\'s route planner first.';
};
