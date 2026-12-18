<!-- Phone: Windy's 'small' bottom strip (no Windy classes). Desktop/tablet: the right pane.
     The connection and the map layers live in session.ts and stay when this panel closes. -->
{#if isMobile}
    <div class="mobile">
        <div class="mobile__row">
            <span class="dot dot--{$status}" title={statusText}></span>
            <input class="url" bind:value={$settings.url} placeholder="ws://localhost:3000/..." />
            <button on:click={toggle}>{$connected ? 'Stop' : 'Connect'}</button>
            <label><input type="checkbox" bind:checked={$settings.follow} /> Follow</label>
        </div>
        {#if $status === 'error' && $errorText}
            <div class="err">{$errorText}</div>
        {/if}
    </div>
{:else}
    <section class="plugin__content">
        <div
            class="plugin__title plugin__title--chevron-back"
            role="button"
            tabindex="0"
            on:click={() => bcast.emit('rqstOpen', 'menu')}
            on:keydown={e => e.key === 'Enter' && bcast.emit('rqstOpen', 'menu')}
        >
            {title}
        </div>

        <div class="box">
            <div class="label">Signal K WebSocket address</div>
            <input class="url" bind:value={$settings.url} disabled={$connected} />
            <div class="row">
                <button class="button button--variant-orange size-s" on:click={toggle}>
                    {$connected ? 'Disconnect' : 'Connect'}
                </button>
                <span class="dot dot--{$status}"></span>
                <span class="size-xs">{statusText}</span>
            </div>
            {#if $errorText && $status !== 'connected'}
                <div class="err">{$errorText}</div>
            {/if}
            <label class="size-xs"><input type="checkbox" bind:checked={$settings.follow} /> Follow boat</label>
        </div>

        <div class="box">
            <button
                class="button size-s"
                disabled={!$connected || !$lastRoute}
                on:click={routeToBoat}
            >
                ⛵ Route start → boat
            </button>
            <div class="size-xs note">
                {#if $lastRoute}
                    Opens your last route ({$lastRoute.points.length} points) in Windy's route planner
                    with its first point moved to the boat. While the route planner is open, the same
                    button is on the data strip.
                {:else}
                    Open a route in Windy's route planner first (right-click the map → Route planner).
                {/if}
            </div>
            {#if routeMsg}
                <div class="err">{routeMsg}</div>
            {/if}
        </div>

        <table class="data">
            <tr><td>Position</td><td>{fmtPos($boat.lat, 'N', 'S')}<br />{fmtPos($boat.lon, 'E', 'W')}</td></tr>
            <tr><td>Speed (SOG)</td><td>{fmt($boat.sog, 1)} kn</td></tr>
            <tr><td>Course (COG)</td><td>{fmt($boat.cog, 0)}°</td></tr>
            <tr><td>Heading</td><td>{fmt($boat.hdg, 0)}°</td></tr>
            <tr><td>Apparent wind</td><td>{fmt($boat.aws, 1)} kn / {fmt($boat.awa, 0)}°</td></tr>
            <tr>
                <td>True wind{$boat.twCalculated ? ' *' : ''}</td>
                <td>{fmt($boat.tws, 1)} kn / {fmt($boat.twd, 0)}°</td>
            </tr>
            <tr><td>Current (drift / set)</td><td>{fmt($boat.drift, 1)} kn / {fmt($boat.set, 0)}°</td></tr>
        </table>
        {#if $boat.twCalculated}
            <div class="size-xs note">* calculated from apparent wind and SOG</div>
        {/if}

        <div class="section">Forecast vs measured{$forecast ? ` (${$forecast.model.toUpperCase()})` : ''}</div>
        <table class="data compare">
            <tr><th></th><th>Measured</th><th>Forecast</th><th>Diff</th></tr>
            <tr>
                <td>Wind</td>
                <td>{fmt($boat.tws, 1)} kn</td>
                <td>{fmt($forecast?.wind, 1)} kn</td>
                <td class={diffClass(diff($boat.tws, $forecast?.wind), 3)}>{fmtDiff(diff($boat.tws, $forecast?.wind), 1, ' kn')}</td>
            </tr>
            <tr>
                <td>Gust</td>
                <td>-</td>
                <td>{fmt($forecast?.gust, 1)} kn</td>
                <td></td>
            </tr>
            <tr>
                <td>Direction</td>
                <td>{fmt($boat.twd, 0)}°</td>
                <td>{fmt($forecast?.dir, 0)}°</td>
                <td class={diffClass(dirDiff($boat.twd, $forecast?.dir), 30)}>{fmtDiff(dirDiff($boat.twd, $forecast?.dir), 0, '°')}</td>
            </tr>
            <tr>
                <td>Pressure</td>
                <td>{fmt($boat.pressure, 1)}</td>
                <td>{fmt($forecast?.pressure, 1)}</td>
                <td class={diffClass(diff($boat.pressure, $forecast?.pressure), 3)}>{fmtDiff(diff($boat.pressure, $forecast?.pressure), 1, '')}</td>
            </tr>
        </table>
        {#if $forecastError}
            <div class="err">{$forecastError}</div>
        {:else if !$forecast}
            <div class="size-xs note">Forecast loads when the first position arrives.</div>
        {:else}
            <div class="size-xs note">
                Pressure in hPa. Forecast for now at the boat's position, model chosen in Windy (ECMWF if it has no point forecast).
            </div>
        {/if}
        <div class="size-xs note">
            Last data: {$boat.updated ? new Date($boat.updated).toLocaleTimeString() : '-'}
        </div>
        <div class="size-xs note">
            Closing this panel keeps the boat and the data strip on the map. Use Disconnect to remove them.
        </div>

        <!-- Same shapes and colours as the map layers in session.ts -->
        <div class="section">Map symbols</div>
        <div class="skw-legend">
            <div class="skw-legend__row">
                <svg viewBox="0 0 24 24" width="22" height="22">
                    <path d="M12 1 C17 8 17.5 14 16 23 L8 23 C6.5 14 7 8 12 1 Z" fill="#ffd600" stroke="#000" stroke-width="1.2" />
                </svg>
                <span><b>Boat</b>: points to the heading (COG if there is no heading)</span>
            </div>
            <div class="skw-legend__row">
                <svg viewBox="0 0 24 24" width="22" height="22">
                    <line x1="2" y1="12" x2="22" y2="12" stroke="#ffd600" stroke-width="2" opacity="0.8" />
                </svg>
                <span><b>Track</b>: last 500 points, a new point every 10 m</span>
            </div>
            <div class="skw-legend__row">
                <svg viewBox="0 0 24 24" width="22" height="22">
                    <line x1="12" y1="1" x2="12" y2="15" stroke="#4fc3f7" stroke-width="3" />
                    <path d="M6 13 L12 22 L18 13 Z" fill="#4fc3f7" />
                </svg>
                <span>
                    <b>True wind</b>: sits on the side the wind comes from and points at the boat;
                    the white number is the wind speed (kn)
                </span>
            </div>
            <div class="skw-legend__row">
                <svg viewBox="0 0 24 24" width="22" height="22">
                    <line x1="12" y1="23" x2="12" y2="8" stroke="#69f0ae" stroke-width="3" />
                    <path d="M6 10 L12 1 L18 10 Z" fill="#69f0ae" />
                </svg>
                <span>
                    <b>Current</b>: points where the water flows to; the green number is the drift (kn).
                    Hidden below 0.1 kn
                </span>
            </div>
        </div>
    </section>
{/if}

<script lang="ts">
    import bcast from '@windy/broadcast';
    import { isMobile } from '@windy/rootScope';
    import { onMount } from 'svelte';

    import { forecast, forecastError } from './forecast';
    import config from './pluginConfig';
    import { lastRoute } from './route';
    import { boat, connected, errorText, moveRouteStartToBoat, settings, start, status, stop } from './session';

    let routeMsg = '';
    const routeToBoat = () => {
        routeMsg = moveRouteStartToBoat();
    };

    const { title } = config;

    $: statusText =
        $status === 'connected'
            ? 'Connected'
            : $status === 'connecting'
              ? 'Connecting…'
              : $status === 'error'
                ? 'Error, retrying'
                : 'Disconnected';

    const fmt = (v: number | undefined, digits: number) => (v === undefined ? '-' : v.toFixed(digits));

    /** Measured minus forecast */
    const diff = (measured?: number, fc?: number) =>
        measured === undefined || fc === undefined ? undefined : measured - fc;

    /** Shortest signed angle from forecast to measured direction, -180..180 */
    const dirDiff = (measured?: number, fc?: number) =>
        measured === undefined || fc === undefined ? undefined : ((measured - fc + 540) % 360) - 180;

    const fmtDiff = (v: number | undefined, digits: number, unit: string) =>
        v === undefined ? '-' : `${v > 0 ? '+' : ''}${v.toFixed(digits)}${unit}`;

    /** Highlights a difference bigger than `limit` */
    const diffClass = (v: number | undefined, limit: number) =>
        v !== undefined && Math.abs(v) > limit ? 'big' : '';

    const fmtPos = (v: number | undefined, pos: string, neg: string) => {
        if (v === undefined) return '-';
        const a = Math.abs(v);
        const d = Math.floor(a);
        return `${d}° ${((a - d) * 60).toFixed(3)}' ${v >= 0 ? pos : neg}`;
    };

    const toggle = () => {
        if ($connected) {
            stop();
            $settings.autoConnect = false;
        } else {
            $settings.autoConnect = true;
            start();
        }
    };

    export const onopen = (_params: unknown) => {
        // Nothing to do: the session in session.ts outlives the panel
    };

    onMount(() => {
        if ($settings.autoConnect) start();
    });
</script>

<style lang="less">
    .box {
        margin-bottom: 15px;
    }
    .label {
        font-size: 12px;
        opacity: 0.7;
        margin-bottom: 4px;
    }
    .url {
        width: 100%;
        box-sizing: border-box;
        padding: 5px;
        font-size: 12px;
        background: rgba(255, 255, 255, 0.1);
        border: 1px solid rgba(255, 255, 255, 0.3);
        color: #fff;
        border-radius: 4px;
        &:disabled {
            opacity: 0.6;
        }
    }
    .row {
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 8px 0;
    }
    .dot {
        display: inline-block;
        width: 10px;
        height: 10px;
        border-radius: 50%;
        background: #888;
        flex: none;
        &--connected {
            background: #4caf50;
        }
        &--connecting {
            background: #ffc107;
        }
        &--error {
            background: #f44336;
        }
    }
    .err {
        color: #ff8a80;
        font-size: 11px;
        margin: 4px 0;
    }
    .data {
        width: 100%;
        font-size: 13px;
        border-collapse: collapse;
        td {
            padding: 5px 0;
            border-bottom: 1px solid rgba(255, 255, 255, 0.15);
            vertical-align: top;
        }
        td:last-child {
            text-align: right;
            font-weight: bold;
        }
    }
    .section {
        margin: 18px 0 6px;
        font-size: 13px;
        font-weight: bold;
    }
    .compare {
        th {
            font-size: 11px;
            font-weight: normal;
            opacity: 0.7;
            text-align: right;
            padding-bottom: 4px;
        }
        td {
            text-align: right;
        }
        td:first-child {
            text-align: left;
        }
        td:last-child {
            font-weight: normal;
        }
        .big {
            color: #ffb74d;
            font-weight: bold;
        }
    }
    // Not ".legend": Windy has a global .legend rule (grey background, float)
    .skw-legend {
        font-size: 12px;
        &__row {
            display: flex;
            align-items: flex-start;
            gap: 10px;
            margin-bottom: 8px;
            svg {
                flex: none;
                background: rgba(255, 255, 255, 0.08);
                border-radius: 4px;
                padding: 2px;
            }
        }
    }
    .note {
        opacity: 0.7;
        margin-top: 6px;
    }
    .mobile {
        background: rgba(32, 32, 32, 0.95);
        color: #fff;
        font-size: 12px;
        padding: 8px 30px 8px 10px;
    }
    .mobile__row {
        display: flex;
        align-items: center;
        gap: 8px;
        .url {
            flex: 1;
            min-width: 0;
        }
    }
    button {
        cursor: pointer;
    }
</style>
