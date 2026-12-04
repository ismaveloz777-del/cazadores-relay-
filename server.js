const http = require("http");
const url = require("url");

const port = process.env.PORT || 8080;
const rooms = new Map();

setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms.entries()) {
    if (now - r.updatedAt > 90000) {
      rooms.delete(code);
    }
  }
}, 30000);

function sendJson(res, statusCode, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(statusCode, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  res.end(body);
}

function handleSyncMessage(msg, res) {
  const action = String(msg.action || "");
  const code = String(msg.room || "").toUpperCase().trim();

  if (!code || code.length < 3) {
    return sendJson(res, 400, { ok: false, error: "Codigo de sala invalido" });
  }

  if (action === "host") {
    rooms.set(code, {
      hostState: msg.state || null,
      guestState: null,
      hostEvents: [],
      guestEvents: [],
      guestJoined: false,
      updatedAt: Date.now()
    });
    return sendJson(res, 200, { ok: true, role: "host", room: code });
  }

  const r = rooms.get(code);
  if (!r) {
    return sendJson(res, 404, { ok: false, error: "Sala no encontrada o expirada" });
  }

  r.updatedAt = Date.now();

  if (action === "join") {
    r.guestJoined = true;
    r.guestState = msg.state || null;
    return sendJson(res, 200, {
      ok: true,
      role: "guest",
      room: code,
      peerJoined: true,
      peerState: r.hostState
    });
  }

  if (action === "sync") {
    const role = String(msg.role || "");
    const incomingEvents = Array.isArray(msg.events) ? msg.events : [];

    if (role === "host") {
      if (msg.state) r.hostState = msg.state;
      if (incomingEvents.length > 0) {
        r.hostEvents.push(...incomingEvents);
        if (r.hostEvents.length > 40) r.hostEvents.splice(0, r.hostEvents.length - 40);
      }
      const outEvents = r.guestEvents.splice(0, r.guestEvents.length);
      return sendJson(res, 200, {
        ok: true,
        peerJoined: r.guestJoined,
        peerState: r.guestState,
        events: outEvents
      });
    } else if (role === "guest") {
      if (msg.state) r.guestState = msg.state;
      if (incomingEvents.length > 0) {
        r.guestEvents.push(...incomingEvents);
        if (r.guestEvents.length > 40) r.guestEvents.splice(0, r.guestEvents.length - 40);
      }
      const outEvents = r.hostEvents.splice(0, r.hostEvents.length);
      return sendJson(res, 200, {
        ok: true,
        peerJoined: true,
        peerState: r.hostState,
        events: outEvents
      });
    }
  }

  if (action === "leave") {
    const role = String(msg.role || "");
    if (role === "host") {
      rooms.delete(code);
    } else if (role === "guest") {
      r.guestJoined = false;
      r.guestState = null;
    }
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 400, { ok: false, error: "Accion desconocida" });
}

const server = http.createServer((req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    });
    return res.end();
  }

  const parsedUrl = url.parse(req.url, true);

  if (parsedUrl.pathname === "/sync") {
    if (req.method === "GET") {
      try {
        const rawD = String(parsedUrl.query.d || "{}");
        const msg = JSON.parse(rawD);
        return handleSyncMessage(msg, res);
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: "Query JSON invalido" });
      }
    }

    if (req.method === "POST") {
      let raw = "";
      req.on("data", (chunk) => {
        raw += chunk;
        if (raw.length > 65536) req.destroy();
      });
      req.on("end", () => {
        try {
          const msg = JSON.parse(raw || "{}");
          return handleSyncMessage(msg, res);
        } catch (e) {
          return sendJson(res, 400, { ok: false, error: "Body JSON invalido" });
        }
      });
      return;
    }
  }

  if (req.method === "GET") {
    return sendJson(res, 200, { ok: true, service: "Cazadores HTTP Relay", rooms: rooms.size });
  }

  sendJson(res, 404, { ok: false, error: "Ruta no encontrada" });
});

server.listen(port, () => {
  console.log("Cazadores HTTP Relay v2 activo en puerto", port);
});
