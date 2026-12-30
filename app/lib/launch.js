const host = require('./host');

const flagLaunch = process.argv.includes('--launch') || process.env.INCA_LAUNCH === '1';

let launchDone = false; // afterListen once per process (listen retry must not open the page twice)

// Node as launcher (--launch, passed by inca.exe). After listen, it opens or reuses the start page.
async function afterListen(nav) {
    // inca.exe starts Node with --launch; bare node server.js stays a server
    if (!flagLaunch) return null;
    if (launchDone) {
        return { skipped: true };
    }
    launchDone = true;
    const url = await host.openStart(nav);
    try {
        require('./ai').startAtLaunch();
    } catch (e) {
    } // ready file only; do not wait (model load)
    return { url };
}

module.exports = {
    afterListen,
    flagLaunch: () => flagLaunch
};
