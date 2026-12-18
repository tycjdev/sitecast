const path = require('node:path');
const webpack = require(path.join(__dirname, 'ps-infra', 'node_modules', 'webpack'));
webpack({
    mode: 'production',
    entry: path.join(__dirname, 'player.js'),
    output: { path: path.join(__dirname, 'www'), filename: 'bundle.js' },
    resolve: { modules: [path.join(__dirname, 'ps-infra', 'node_modules'), 'node_modules'], mainFields: ['main'] }
}, (error, stats) => {
    if (error || stats.hasErrors()) {
        console.error(error || stats.toString({ all: false, errors: true }));
        process.exitCode = 1;
    }
});
