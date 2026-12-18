import type { ExternalPluginConfig } from '@windy/interfaces';

const config: ExternalPluginConfig = {
    name: 'windy-plugin-signalk-to-windy',
    version: '1.0.0',
    icon: '⛵',
    title: 'SignalK to Windy',
    description:
        'See your boat live on the Windy map: position, track, speed, course, heading, wind and current from your Signal K server.',
    author: 'altarceyhun',
    repository: 'https://github.com/altarceyhun/windy-plugin-signalk-to-windy',
    desktopUI: 'rhpane',
    mobileUI: 'fullscreen',
    routerPath: '/signalk-to-windy',
};

export default config;
