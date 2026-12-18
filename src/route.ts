/**
 * Moves the first waypoint of Windy's route planner to the boat.
 *
 * The open route is read from its numbered waypoint markers on the map ("distance-icon"; they
 * exist only while the route planner is open). On windy.com the route is also in the URL,
 * /route-planner/<view>/<lat,lon;lat,lon;...>, but the mobile app does not update the URL.
 * A route is (re)opened with bcast.emit('rqstOpen', 'rplanner', { coords, view }), as Windy's
 * own GPX import does. Opening a right-hand pane (like this plugin's panel) closes the route
 * planner, so the last route seen is remembered here.
 */
import bcast from '@windy/broadcast';
import { map } from '@windy/map';
import { writable } from 'svelte/store';

export interface Route {
    /** Route planner view, e.g. 'boat', 'vfr', 'elevation' */
    view: string;
    /** Waypoints as 'lat,lon' strings */
    points: string[];
}

/** The route planner is open now */
export const routeOpen = writable(false);
/** The last route seen in the route planner, kept after it closes */
export const lastRoute = writable<Route | null>(null);

const ROUTE_RE = /^\/route-planner\/([^/]+)\/([^/?#]+)/;
const POLL_MS = 1000;

let timer: ReturnType<typeof setInterval> | undefined;

/** The route planner view last seen in the URL ('boat' until then) */
let lastView = 'boat';

/** The open route's waypoints from the URL (windy.com only) */
const readUrl = (): Route | null => {
    const m = location.pathname.match(ROUTE_RE);
    if (!m) return null;
    const points = decodeURIComponent(m[2])
        .split(';')
        .filter(p => /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(p.trim()));
    // A saved route opened by id has no coordinates in the URL
    return points.length ? { view: m[1], points } : null;
};

/** The open route's waypoints from its numbered markers on the map, in order */
const readMarkers = (): string[] => {
    const found: { n: number; point: string }[] = [];
    map.eachLayer((layer: L.Layer) => {
        const marker = layer as L.Marker;
        const icon = marker.options?.icon?.options as { className?: string; html?: unknown } | undefined;
        if (!icon || !String(icon.className ?? '').includes('distance-icon')) return;
        if (typeof marker.getLatLng !== 'function') return;
        // html is like '<span class="iconfont">(icon glyph)</span><div>1</div>'
        const digits = String(icon.html ?? '')
            .replace(/<[^>]*>/g, '')
            .match(/\d+/);
        if (!digits) return;
        const n = parseInt(digits[0], 10);
        const { lat, lng } = marker.getLatLng();
        found.push({ n, point: `${lat.toFixed(5)},${lng.toFixed(5)}` });
    });
    return found.sort((a, b) => a.n - b.n).map(f => f.point);
};

/** Reads the open route; null when the route planner is not open. */
const readRoute = (): Route | null => {
    const url = readUrl();
    if (url) lastView = url.view;
    const points = readMarkers();
    if (points.length >= 2) return { view: lastView, points };
    return url;
};

const poll = () => {
    const r = readRoute();
    routeOpen.set(r !== null);
    if (r) lastRoute.set(r);
};

export const startRouteWatch = () => {
    if (timer) return;
    poll();
    timer = setInterval(poll, POLL_MS);
};

export const stopRouteWatch = () => {
    if (timer) clearInterval(timer);
    timer = undefined;
    routeOpen.set(false);
};

/**
 * Replaces the route's first waypoint with the boat's position and (re)opens the route
 * planner with it. Uses the open route, or the last one seen if it has been closed.
 */
export const startRouteAtBoat = (lat: number, lon: number, route: Route | null): boolean => {
    const r = readRoute() ?? route;
    if (!r || !r.points.length) return false;
    const points = [...r.points];
    points[0] = `${lat.toFixed(4)},${lon.toFixed(4)}`;
    bcast.emit('rqstOpen', 'rplanner' as never, { coords: points.join(';'), view: r.view } as never);
    return true;
};
