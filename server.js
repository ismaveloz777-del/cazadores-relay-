const { WebSocketServer } = require("ws");
const port = process.env.PORT || 8080;
const wss = new WebSocketServer({ port });

// Salas activas: { "K7MP": { host: ws, guest: ws } }
const rooms = new Map();

wss.on("connection", (ws, req) => {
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

console.log("Cazadores Relay escuchando en puerto", port);
