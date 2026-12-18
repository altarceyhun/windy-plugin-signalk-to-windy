/**
 * Windy's point forecast for the boat's position, for comparing with what the boat measures.
 * The hourly series is fetched rarely (move, model change, age) and the value for "now" is
 * interpolated from it once a minute.
 */
import { getPointForecastData } from '@windy/fetch';
import { pointProducts } from '@windy/rootScope';
import store from '@windy/store';
import { writable } from 'svelte/store';

export interface ForecastNow {
    /** Forecast model used, e.g. 'ecmwf' */
    model: string;
    /** Wind speed, knots */
    wind?: number;
    /** Wind gust, knots */
    gust?: number;
    /** Wind direction (from, true), degrees */
    dir?: number;
    /** Pressure, hPa */
    pressure?: number;
    /** When the series was fetched (ms) */
    fetched: number;
}

export const forecast = writable<ForecastNow | null>(null);
export const forecastError = writable('');

const MS_TO_KN = 1.943844;
/** Refetch after this long, after moving this far, or when the model changes */
const MAX_AGE_MS = 60 * 60 * 1000;
const MAX_MOVE_M = 10000;
const RECOMPUTE_MS = 60 * 1000;
/** Fallback when the model chosen in Windy has no point forecast with wind */
const DEFAULT_MODEL = 'ecmwf';

interface Series {
    model: string;
    lat: number;
    lon: number;
    fetched: number;
    ts: number[];
    wind: number[];
    gust: number[];
    dir: number[];
    pressure: number[];
}

let series: Series | undefined;
let loading = false;
let lastPos: { lat: number; lon: number } | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
let productListener: (() => void) | undefined;

const distanceM = (aLat: number, aLon: number, bLat: number, bLon: number) => {
    const r = Math.PI / 180;
    const dLat = (bLat - aLat) * r;
    const dLon = (bLon - aLon) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
};

/** The model selected in Windy, if it has a point forecast with wind; otherwise ECMWF. */
const currentModel = (): string => {
    const p = String(store.get('product'));
    const ok =
        (pointProducts as readonly string[]).includes(p) && !/waves|cams/i.test(p);
    return ok ? p : DEFAULT_MODEL;
};

const toNumbers = (a: unknown): number[] =>
    Array.isArray(a) ? a.map(v => (typeof v === 'number' ? v : NaN)) : [];

/**
 * Linear interpolation of a series at time t (models give 1 or 3 hour steps). Directions
 * (`angle`) take the shorter way round, so 350° and 10° give 0°, not 180°.
 */
const valueAt = (ts: number[], values: number[], t: number, angle = false): number | undefined => {
    if (!ts.length || !values.length) return undefined;
    let i = ts.findIndex(x => x >= t);
    if (i === -1) return undefined; // past the end of the forecast
    if (i === 0) return Number.isFinite(values[0]) ? values[0] : undefined;
    const t0 = ts[i - 1];
    const t1 = ts[i];
    const v0 = values[i - 1];
    const v1 = values[i];
    if (!Number.isFinite(v0) || !Number.isFinite(v1)) return undefined;
    const k = (t - t0) / (t1 - t0);
    if (angle) {
        const delta = ((v1 - v0 + 540) % 360) - 180;
        return (((v0 + delta * k) % 360) + 360) % 360;
    }
    return v0 + (v1 - v0) * k;
};

const recompute = () => {
    if (!series) return;
    const now = Date.now();
    const wind = valueAt(series.ts, series.wind, now);
    const gust = valueAt(series.ts, series.gust, now);
    const dir = valueAt(series.ts, series.dir, now, true);
    const pressure = valueAt(series.ts, series.pressure, now);
    forecast.set({
        model: series.model,
        wind: wind === undefined ? undefined : wind * MS_TO_KN,
        gust: gust === undefined ? undefined : gust * MS_TO_KN,
        dir,
        pressure: pressure === undefined ? undefined : pressure / 100,
        fetched: series.fetched,
    });
};

const load = async (lat: number, lon: number) => {
    if (loading) return;
    loading = true;
    const model = currentModel();
    try {
        const { data } = await getPointForecastData(model as never, { lat, lon, step: 1, interpolate: true });
        const d = data.data;
        series = {
            model,
            lat,
            lon,
            fetched: Date.now(),
            ts: toNumbers(d.ts),
            wind: toNumbers(d.wind),
            gust: toNumbers(d.windGust),
            dir: toNumbers(d.windDir),
            pressure: toNumbers(d.pressure),
        };
        forecastError.set('');
        recompute();
    } catch (e) {
        forecastError.set(`Forecast unavailable (${model}): ${String((e as Error)?.message ?? e)}`);
    } finally {
        loading = false;
    }
};

/** Called with every boat position; fetches only when needed. */
export const updateForecastPosition = (lat: number, lon: number) => {
    lastPos = { lat, lon };
    const stale =
        !series ||
        series.model !== currentModel() ||
        Date.now() - series.fetched > MAX_AGE_MS ||
        distanceM(series.lat, series.lon, lat, lon) > MAX_MOVE_M;
    if (stale) load(lat, lon);
};

export const startForecast = () => {
    if (timer) return;
    timer = setInterval(recompute, RECOMPUTE_MS);
    const onProduct = () => {
        if (lastPos) updateForecastPosition(lastPos.lat, lastPos.lon);
    };
    store.on('product', onProduct);
    productListener = () => store.off('product', onProduct);
};

export const stopForecast = () => {
    if (timer) clearInterval(timer);
    timer = undefined;
    productListener?.();
    productListener = undefined;
    series = undefined;
    lastPos = undefined;
    forecast.set(null);
    forecastError.set('');
};
