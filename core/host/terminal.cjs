"use strict";
const net = require("node:net");
const [verb, id, ...args] = process.argv.slice(2);
if (!["read", "list", "run"].includes(verb)) throw Error("Use list | read ID | run ID COMMAND");
const data = Buffer.from(JSON.stringify({verb, id: Number(id), command: args.join(" "), cwd: process.cwd()}));
const header = Buffer.alloc(4);
header.writeUInt32BE(data.length);
const socket = net.connect("\0ce-tabs-" + process.getuid(), () => {
  socket.write(Buffer.concat([header, data]));
});
socket.on("data", chunk => process.stdout.write(chunk));
socket.setTimeout(10000, () => socket.destroy(new Error("Terminal timed out")));
socket.on("error", () => { console.error("Enable AI sharing in the selected terminal tab."); process.exitCode = 1; });
