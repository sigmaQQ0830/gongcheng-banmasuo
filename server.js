"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = Number(process.env.PORT || 8787);
const ROOT = __dirname;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

const server = http.createServer((req, res) => {
  let rel = decodeURIComponent((req.url || "/").split("?")[0]);
  if (rel === "/healthz") {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    res.end("ok");
    return;
  }
  if (rel === "/") rel = "/index.html";
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end("forbidden"); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end("not found"); return; }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream" });
    res.end(buf);
  });
});

const wss = new WebSocketServer({ server });
const rooms = new Map();
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function newCode() {
  for (let tries = 0; tries < 50; tries++) {
    let c = "";
    for (let i = 0; i < 4; i++) c += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    if (!rooms.has(c)) return c;
  }
  return String(Date.now()).slice(-4);
}
function send(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function other(room, ws) { return room.host === ws ? room.guest : room.host; }

wss.on("connection", ws => {
  ws.room = null;
  ws.role = null;

  ws.on("message", raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch (_) { return; }
    if (!msg || !msg.type) return;

    if (msg.type === "create") {
      if (ws.room) return;
      const code = newCode();
      rooms.set(code, { host: ws, guest: null });
      ws.room = code; ws.role = "host";
      send(ws, { type: "created", code });
      return;
    }

    if (msg.type === "join") {
      const code = String(msg.code || "").trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) { send(ws, { type: "error", message: "房间不存在" }); return; }
      if (room.guest) { send(ws, { type: "error", message: "房间已满" }); return; }
      room.guest = ws; ws.room = code; ws.role = "guest";
      send(ws, { type: "joined", code });
      send(room.host, { type: "peer" });
      return;
    }

    if (msg.type === "relay") {
      if (!ws.room) return;
      const room = rooms.get(ws.room);
      if (!room) return;
      send(other(room, ws), { type: "relay", payload: msg.payload });
      return;
    }
  });

  ws.on("close", () => {
    if (!ws.room) return;
    const room = rooms.get(ws.room);
    if (!room) return;
    const peer = other(room, ws);
    send(peer, { type: "left" });
    rooms.delete(ws.room);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`攻城·绊马索 联机服务：http://0.0.0.0:${PORT}`);
});
