/**
 * Minimal Signal K WebSocket client.
 *
 * Signal K parses the NMEA 0183 sentences it receives (and serves them again on TCP 10110),
 * and publishes the same data as JSON deltas on its WebSocket stream. A browser cannot open
 * a raw TCP socket, so this client reads the WebSocket stream instead.
 */

export interface BoatData {
    lat?: number;
    lon?: number;
    /** Speed over ground, knots */
    sog?: number;
    /** Course over ground (true), degrees */
    cog?: number;
    /** Heading (true, or magnetic if no true is available), degrees */
    hdg?: number;
    /** Apparent wind speed, knots */
    aws?: number;
    /** Apparent wind angle, degrees, -180..180 (positive = starboard) */
    awa?: number;
    /** True wind speed, knots */
    tws?: number;
    /** True wind direction (where it blows from), degrees 0..360 */
    twd?: number;
    /** True wind values were calculated here from apparent wind, not received */
    twCalculated?: boolean;
    /** Air pressure, hPa */
    pressure?: number;
    /** Current speed (drift), knots */
    drift?: number;
    /** Current direction (set: where the water flows TO, true), degrees */
    set?: number;
    /** Time the last delta arrived (ms) */
    updated?: number;
}

export type Status = 'disconnected' | 'connecting' | 'connected' | 'error';

const MS_TO_KN = 1.943844;
const RAD_TO_DEG = 180 / Math.PI;

const PATHS = [
    'navigation.position',
    'navigation.speedOverGround',
    'navigation.courseOverGroundTrue',
    'navigation.headingTrue',
    'navigation.headingMagnetic',
    'environment.wind.speedApparent',
    'environment.wind.angleApparent',
    'environment.wind.speedTrue',
    'environment.wind.directionTrue',
    'environment.wind.angleTrueWater',
    'environment.outside.pressure',
    'environment.current',
];

/**
 * A server that loses power (or a boat out of Wi-Fi range) never closes the socket, so the
 * browser keeps it "open" for minutes. No message for this long counts as a lost connection.
 * Signal K sends position and other values about every second while it is alive.
 */
const STALE_MS = 15000;
/** A connect attempt to an unreachable host can hang this long before it gives up */
const CONNECT_TIMEOUT_MS = 10000;

const norm360 = (deg: number) => ((deg % 360) + 360) % 360;
const norm180 = (deg: number) => {
    const d = norm360(deg);
    return d > 180 ? d - 360 : d;
};

interface Raw {
    [path: string]: unknown;
}

/** Turns the latest raw Signal K values (SI units) into display values. */
function toBoatData(raw: Raw, updated: number): BoatData {
    const num = (p: string) => (typeof raw[p] === 'number' ? (raw[p] as number) : undefined);
    const out: BoatData = { updated };

    const pos = raw['navigation.position'] as { latitude?: number; longitude?: number } | undefined;
    if (pos && typeof pos.latitude === 'number' && typeof pos.longitude === 'number') {
        out.lat = pos.latitude;
        out.lon = pos.longitude;
    }

    const sog = num('navigation.speedOverGround');
    const cog = num('navigation.courseOverGroundTrue');
    const hdgT = num('navigation.headingTrue');
    const hdgM = num('navigation.headingMagnetic');
    if (sog !== undefined) out.sog = sog * MS_TO_KN;
    if (cog !== undefined) out.cog = norm360(cog * RAD_TO_DEG);
    const hdg = hdgT ?? hdgM;
    if (hdg !== undefined) out.hdg = norm360(hdg * RAD_TO_DEG);

    const pressure = num('environment.outside.pressure');
    if (pressure !== undefined) out.pressure = pressure / 100;

    // Signal K: { drift: m/s, setTrue: rad, setMagnetic: rad }
    const current = raw['environment.current'] as { drift?: number; setTrue?: number } | undefined;
    if (current && typeof current.drift === 'number' && typeof current.setTrue === 'number') {
        out.drift = current.drift * MS_TO_KN;
        out.set = norm360(current.setTrue * RAD_TO_DEG);
    }

    const aws = num('environment.wind.speedApparent');
    const awa = num('environment.wind.angleApparent');
    if (aws !== undefined) out.aws = aws * MS_TO_KN;
    if (awa !== undefined) out.awa = norm180(awa * RAD_TO_DEG);

    const tws = num('environment.wind.speedTrue');
    const twd = num('environment.wind.directionTrue');
    const twa = num('environment.wind.angleTrueWater');
    // Bow direction: heading, or COG when there is no compass
    const bow = out.hdg ?? out.cog;

    if (tws !== undefined) out.tws = tws * MS_TO_KN;
    if (twd !== undefined) {
        out.twd = norm360(twd * RAD_TO_DEG);
    } else if (twa !== undefined && bow !== undefined) {
        out.twd = norm360(bow + twa * RAD_TO_DEG);
    }

    // Only apparent wind (common with plain NMEA MWV): derive true wind from boat speed.
    // SOG stands in for speed through water, which is close enough for a simple display.
    if ((out.tws === undefined || out.twd === undefined) && out.aws !== undefined && out.awa !== undefined && bow !== undefined) {
        const a = out.awa / RAD_TO_DEG;
        const boat = out.sog ?? 0;
        const x = out.aws * Math.sin(a);
        const y = out.aws * Math.cos(a) - boat;
        out.tws ??= Math.hypot(x, y);
        out.twd ??= norm360(bow + Math.atan2(x, y) * RAD_TO_DEG);
        out.twCalculated = true;
    }

    return out;
}

/**
 * Connects to a Signal K stream URL (e.g. ws://localhost:3000/signalk/v1/stream?subscribe=none)
 * and reconnects on its own until `close()` is called.
 */
export function connectSignalK(
    url: string,
    onData: (data: BoatData) => void,
    onStatus: (status: Status, detail?: string) => void,
): { close: () => void } {
    const raw: Raw = {};
    let ws: WebSocket | undefined;
    let closed = false;
    let retryMs = 2000;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let watchTimer: ReturnType<typeof setInterval> | undefined;
    let openedAt = 0;
    let lastMsgAt = 0;
    /** The connection was lost: stay red ('error') while retrying instead of yellow */
    let lost = false;

    /** Drops the current socket without its close handler and tries again later */
    const drop = (why: string) => {
        if (ws) {
            ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
            try {
                ws.close();
            } catch {
                // ignore
            }
            ws = undefined;
        }
        lost = true;
        onStatus('error', why);
        scheduleRetry();
    };

    const watch = () => {
        if (closed || !ws) return;
        const now = Date.now();
        if (ws.readyState === WebSocket.CONNECTING && now - openedAt > CONNECT_TIMEOUT_MS) {
            drop('Connection lost: no answer from the Signal K server');
        } else if (ws.readyState === WebSocket.OPEN && now - lastMsgAt > STALE_MS) {
            drop(`Connection lost: no data for ${STALE_MS / 1000} s`);
        }
    };

    const open = () => {
        if (closed) return;
        if (!lost) onStatus('connecting');
        openedAt = Date.now();
        try {
            ws = new WebSocket(url);
        } catch (e) {
            // Thrown synchronously for a bad URL or a blocked (mixed content) ws:// address
            onStatus('error', String((e as Error)?.message ?? e));
            scheduleRetry();
            return;
        }

        ws.onopen = () => {
            retryMs = 2000;
            lastMsgAt = Date.now();
            lost = false;
            onStatus('connected');
            ws?.send(
                JSON.stringify({
                    context: 'vessels.self',
                    subscribe: PATHS.map(path => ({ path, period: 1000, policy: 'instant' })),
                }),
            );
        };

        ws.onmessage = ev => {
            lastMsgAt = Date.now();
            let msg: { updates?: { values?: { path: string; value: unknown }[] }[] };
            try {
                msg = JSON.parse(String(ev.data));
            } catch {
                return;
            }
            if (!msg.updates) return; // hello message, etc.
            let changed = false;
            for (const u of msg.updates) {
                for (const v of u.values ?? []) {
                    raw[v.path] = v.value;
                    changed = true;
                }
            }
            if (changed) onData(toBoatData(raw, Date.now()));
        };

        ws.onerror = () => onStatus('error', 'WebSocket error (address, network, or ws:// blocked on https)');

        ws.onclose = () => {
            ws = undefined;
            if (closed) return;
            // A socket that never opened already reported its error in onerror
            if (lastMsgAt >= openedAt) onStatus('error', 'Connection lost: the server closed the connection');
            lost = true;
            scheduleRetry();
        };
    };

    const scheduleRetry = () => {
        if (closed) return;
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = setTimeout(open, retryMs);
        retryMs = Math.min(retryMs * 2, 15000);
    };

    open();
    watchTimer = setInterval(watch, 2000);

    return {
        close: () => {
            closed = true;
            if (retryTimer) clearTimeout(retryTimer);
            if (watchTimer) clearInterval(watchTimer);
            if (ws) {
                ws.onclose = null;
                ws.close();
            }
            onStatus('disconnected');
        },
    };
}
