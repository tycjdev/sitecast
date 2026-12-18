// Epic's player HTTP listener lacks a host option in this revision.
// Restrict every TCP listener in this dedicated process before loading Wilbur.
const net = require('node:net');
const http = require('node:http');
const path = require('node:path');
const host = '127.0.0.1';
const api = require('./api.cjs');
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function(options, ...args) {
    const port = Number(typeof options === 'object' ? options.port : options);
    if (![8180, 8888, 8889].includes(port)) throw Error('Unexpected listener ' + port);
    const cb = args.find(arg => typeof arg === 'function');
    const local = { ...(typeof options === 'object' ? options : {}), host, port };
    return cb ? listen.call(this, local, cb) : listen.call(this, local);
};
const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function(event, ...args) {
    if (event === 'upgrade' || event === 'request') {
        const req = args[0];
        const port = req.socket.localPort;
        const origin = req.headers.origin;
        if ((port === 8180 && req.headers.host !== '127.0.0.1:8180') ||
            (port === 8180 && origin && origin !== 'http://127.0.0.1:8180') ||
            (port !== 8180 && origin && !/^(?:http|ws):\/\/127\.0\.0\.1(?::8888)?\/?$/.test(origin))) {
            console.warn('Rejected origin', port, origin);
            req.socket.destroy();
            return false;
        }
        // state-changing API calls must come from the app page itself
        if (event === 'request' && port === 8180 && req.url.startsWith('/api/')) {
            if (req.method !== 'GET' && origin !== 'http://127.0.0.1:8180') { req.socket.destroy(); return false; }
            api.handle(req, args[1]);
            return true;
        }
    }
    return emit.call(this, event, ...args);
};
process.chdir(path.join(__dirname, 'ps-infra', 'SignallingWebServer'));  // Epic's PixelStreamingInfrastructure, fetched by Setup.ps1
const entry = path.resolve('dist/index.js');
process.argv = [process.execPath, entry, '--serve', '--http_root', path.join(__dirname, 'www'),
    '--homepage', 'index.html', '--player_port', '8180', '--streamer_port', '8888',
    '--streamer_host', host, '--sfu_host', host, '--sfu_port', '8889', '--max_players', '1', ...(process.env.SITECAST_DEBUG ? ['--console_messages', 'verbose', '--log_level_console', 'debug'] : [])];
require(entry);
