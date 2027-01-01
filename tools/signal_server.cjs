// A local stand-in for the public server that introduces a host's device to their friends' devices.
// The friends test uses it so it never depends on the internet. Needs `npm install --no-save peer`.
// Example: node tools/signal_server.cjs 9000
const { PeerServer } = require("peer");
PeerServer({ port: Number(process.argv[2] ?? 9000), host: "127.0.0.1", path: "/" }, () => console.log("signal ready"));
