const http = require("http");
const { WebSocketServer } = require("ws");

const port = process.env.PORT || 8080;

// Servidor HTTP necesario para el health-check de Render (evita que cierre los WebSockets)
const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("Cazadores Relay OK");
});

const wss = new WebSocketServer({ server });
const rooms = new Map();

// Latido cada 15s para mantener vivos los WebSockets en Render y redes móviles
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 15000);

wss.on("connection", (ws, req) => {
  ws.isAlive = true;
  ws.on("pong", () => { ws.isAlive = true; });

  const url = new URL(req.url, `http://localhost:${port}`);
  const code = (url.searchParams.get("room") || "").toUpperCase().trim();
  const role = url.searchParams.get("role") || "guest";

  if (!code) { ws.close(); return; }

  if (role === "host") {
    rooms.set(code, { host: ws, guest: null });
    ws.send(JSON.stringify({ type: "hosted", room: code }));
  } else {
    const r = rooms.get(code);
    if (!r || !r.host || r.host.readyState !== 1) {
      ws.send(JSON.stringify({ type: "error", msg: "Sala no encontrada" }));
      ws.close();
      return;
    }
    r.guest = ws;
    r.host.send(JSON.stringify({ type: "peer_joined" }));
    ws.send(JSON.stringify({ type: "joined", room: code }));
  }

  ws.on("message", (data, isBinary) => {
    const r = rooms.get(code);
    if (!r) return;
    const target = (ws === r.host) ? r.guest : r.host;
    if (target && target.readyState === 1) {
      target.send(data, { binary: isBinary });
    }
  });

  ws.on("close", () => {
    const r = rooms.get(code);
    if (!r) return;
    if (ws === r.host) {
      if (r.guest && r.guest.readyState === 1) r.guest.close();
      rooms.delete(code);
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
