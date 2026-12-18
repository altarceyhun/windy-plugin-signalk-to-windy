<!-- Data strip that stays on screen next to Windy's timeline while connected. Click opens the plugin. -->
<div
    class="strip"
    class:strip--mobile={mobile}
    role="button"
    tabindex="0"
    title={config.title}
    on:click={openPanel}
    on:keydown={e => e.key === 'Enter' && openPanel()}
>
    <span class="dot dot--{$status}"></span>
    {#if $status === 'error'}
        <span class="lost" title={$errorText}>Connection lost</span>
    {/if}
    <span class="item"><span class="k">SOG</span> {fmt($boat.sog, 1)} kn</span>
    <span class="item"><span class="k">COG</span> {fmt($boat.cog, 0)}°</span>
    <span class="item"><span class="k">HDG</span> {fmt($boat.hdg, 0)}°</span>
    <span class="item"><span class="k">AWS</span> {fmt($boat.aws, 1)} kn</span>
    <span class="item"><span class="k">TWS</span> {fmt($boat.tws, 1)} kn</span>
    <span class="item"><span class="k">TWD</span> {fmt($boat.twd, 0)}°</span>
    {#if $forecast}
        <span class="item fc" title="Windy forecast at the boat, now ({$forecast.model})">
            <span class="k">FCST</span> {fmt($forecast.wind, 1)} kn {fmt($forecast.dir, 0)}°
        </span>
    {/if}
    {#if $boat.drift !== undefined}
        <span class="item cur"><span class="k">CUR</span> {fmt($boat.drift, 1)} kn {fmt($boat.set, 0)}°</span>
    {/if}
    {#if $routeOpen}
        <!-- Only while Windy's route planner is open: opening the plugin panel would close it -->
        <button
            class="route-btn"
            title="Move the first waypoint of the route to the boat's position"
            on:click|stopPropagation={routeToBoat}
            on:keydown|stopPropagation
        >
            ⛵ Route start → boat
        </button>
    {:else}
        <!-- Route planner closed: the follow switch takes the button's place -->
        <button
            class="follow-btn"
            class:follow-btn--on={$settings.follow}
            title="Keep the boat centred on the map"
            on:click|stopPropagation={() => ($settings.follow = !$settings.follow)}
            on:keydown|stopPropagation
        >
            {$settings.follow ? '◉' : '○'} Follow boat
        </button>
    {/if}
    {#if routeMsg}
        <span class="route-msg">{routeMsg}</span>
    {/if}
</div>

<script lang="ts">
    import { forecast } from './forecast';
    import config from './pluginConfig';
    import { routeOpen } from './route';
    import { boat, errorText, moveRouteStartToBoat, openPanel, settings, status } from './session';

    export let mobile = false;

    let routeMsg = '';
    let routeMsgTimer: ReturnType<typeof setTimeout> | undefined;

    const routeToBoat = () => {
        routeMsg = moveRouteStartToBoat();
        if (routeMsgTimer) clearTimeout(routeMsgTimer);
        if (routeMsg) routeMsgTimer = setTimeout(() => (routeMsg = ''), 4000);
    };

    const fmt = (v: number | undefined, digits: number) => (v === undefined ? '-' : v.toFixed(digits));
</script>

<style>
    .strip {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 5px 12px;
        background: rgba(20, 20, 20, 0.85);
        color: #fff;
        font-size: 13px;
        border-radius: 14px;
        flex-wrap: wrap;
        row-gap: 2px;
        cursor: pointer;
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
    }
    .strip--mobile {
        border-radius: 0;
        gap: 4px 10px;
        padding: 4px 8px;
        font-size: 12px;
    }
    .k {
        opacity: 0.6;
        font-size: 0.85em;
    }
    .item {
        white-space: nowrap;
        font-weight: bold;
    }
    .route-btn {
        border: 1px solid #ffd600;
        background: rgba(255, 214, 0, 0.15);
        color: #ffd600;
        border-radius: 10px;
        padding: 2px 10px;
        font: inherit;
        font-weight: bold;
        white-space: nowrap;
        cursor: pointer;
    }
    .route-btn:hover {
        background: rgba(255, 214, 0, 0.3);
    }
    .follow-btn {
        border: 1px solid rgba(255, 255, 255, 0.5);
        background: transparent;
        color: #fff;
        border-radius: 10px;
        padding: 2px 10px;
        font: inherit;
        white-space: nowrap;
        cursor: pointer;
        opacity: 0.8;
    }
    .follow-btn--on {
        border-color: #4fc3f7;
        background: rgba(79, 195, 247, 0.2);
        color: #4fc3f7;
        font-weight: bold;
        opacity: 1;
    }
    .lost {
        color: #ff5252;
        font-weight: bold;
        white-space: nowrap;
    }
    .route-msg {
        color: #ff8a80;
        white-space: nowrap;
    }
    .fc {
        color: #ffe082;
    }
    .cur {
        color: #69f0ae;
    }
    .dot {
        display: inline-block;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #888;
        flex: none;
    }
    .dot--connected {
        background: #4caf50;
    }
    .dot--connecting {
        background: #ffc107;
    }
    .dot--error {
        background: #f44336;
    }
</style>
