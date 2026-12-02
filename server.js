const http = require("http");
const { WebSocketServer } = require("ws");

const port = process.env.PORT || 8080;
const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("Cazadores Relay OK");
});

const wss = new WebSocketServer({ server });
const rooms = new Map();

setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 15000);

wss.on("connection", (ws) => {
  ws.isAlive = true;
  ws.on("pong", () => { ws.isAlive = true; });
  ws.roomCode = "";
  ws.role = "";

  ws.on("message", (data, isBinary) => {
    if (!isBinary) {
      try {
        const msg = JSON.parse(data.toString());
        if (msg.type === "host" && msg.room) {
          const code = String(msg.room).toUpperCase().trim();
          ws.roomCode = code;
          ws.role = "host";
          rooms.set(code, { host: ws, guest: null });
          ws.send(JSON.stringify({ type: "hosted", room: code }));
          return;
        }
        if (msg.type === "join" && msg.room) {
          const code = String(msg.room).toUpperCase().trim();
          const r = rooms.get(code);
          if (!r || !r.host || r.host.readyState !== 1) {
            ws.send(JSON.stringify({ type: "error", msg: "Sala no encontrada" }));
            ws.close();
            return;
          }
          ws.roomCode = code;
          ws.role = "guest";
          r.guest = ws;
          r.host.send(JSON.stringify({ type: "peer_joined" }));
          ws.send(JSON.stringify({ type: "joined", room: code }));
          return;
        }
      } catch (_) {}
    }

    const r = rooms.get(ws.roomCode);
    if (!r) return;
    const target = (ws === r.host) ? r.guest : r.host;
    if (target && target.readyState === 1) {
      target.send(data, { binary: isBinary });
    }
  });

  ws.on("close", () => {
    const r = rooms.get(ws.roomCode);
    if (!r) return;
    if (ws === r.host) {
      if (r.guest && r.guest.readyState === 1) r.guest.close();
      rooms.delete(ws.roomCode);
    } else if (ws === r.guest) {
      r.guest = null;
      if (r.host && r.host.readyState === 1) {
        r.host.send(JSON.stringify({ type: "peer_left" }));
      }
    }
  });
});

server.listen(port, () => {
  console.log("Cazadores Relay HTTP+WS activo en puerto", port);
});
