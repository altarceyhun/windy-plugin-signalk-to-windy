/**
 * Moves the first waypoint of Windy's route planner to the boat.
 *
 * Windy keeps the open route in the URL: /route-planner/<view>/<lat,lon;lat,lon;...>, and
 * opens one with bcast.emit('rqstOpen', 'rplanner', { coords, view }), as its own GPX import
 * does. Opening a right-hand pane (like this plugin's panel) closes the route planner and the
 * route leaves the URL, so the last route seen is remembered here.
 */
import bcast from '@windy/broadcast';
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

/** Reads the open route from the URL; null when the route planner is not open. */
const readRoute = (): Route | null => {
    const m = location.pathname.match(ROUTE_RE);
    if (!m) return null;
    const points = decodeURIComponent(m[2])
        .split(';')
        .filter(p => /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(p.trim()));
    // A saved route opened by id has no coordinates in the URL
    return points.length ? { view: m[1], points } : null;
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
