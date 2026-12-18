import type { ExternalPluginConfig } from '@windy/interfaces';

const config: ExternalPluginConfig = {
    name: 'windy-plugin-signalk-to-windy',
    version: '0.1.4',
    icon: '⛵',
    title: 'SignalK to Windy',
    description:
        'Shows live boat data (position, SOG, COG, heading, wind) from a Signal K server on the Windy map.',
    author: 'altarceyhun',
    desktopUI: 'rhpane',
    mobileUI: 'fullscreen',
    routerPath: '/signalk-to-windy',
    private: true,
};

export default config;
