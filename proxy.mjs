import { WebSocketServer, WebSocket } from "ws";
import { createServer } from "http";

const FEEDS = {
  "/binance-spot": "wss://data-stream.binance.com/ws/btcusdt@trade",
  "/binance-perp": "wss://fstream.binance.com/ws/btcusdt@trade",
};

const HEADERS = {
  Origin: "https://insilicoterminal.com",
  "User-Agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36",
  "Accept-Encoding": "gzip, deflate, br, zstd",
  "Accept-Language": "en-US,en;q=0.9",
  "Cache-Control": "no-cache",
  Pragma: "no-cache",
  "Sec-GPC": "1",
};

const server = createServer();
const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const path = req.url;
  const target = FEEDS[path];

  if (!target) {
    socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (client) => {
    const upstream = new WebSocket(target, {
      headers: HEADERS,
      perMessageDeflate: true,
    });

    upstream.on("open", () => {
      console.log(`[proxy] ${path} upstream connected`);
    });

    upstream.on("message", (data, isBinary) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(isBinary ? data : data.toString());
      }
    });

    upstream.on("close", (code, reason) => {
      console.log(`[proxy] ${path} upstream closed: ${code} ${reason}`);
      client.close();
    });

    upstream.on("error", (err) => {
      console.error(`[proxy] ${path} upstream error:`, err.message);
      upstream.close();
    });

    client.on("message", (data) => {
      if (upstream.readyState === WebSocket.OPEN) {
        upstream.send(data);
      }
    });

    client.on("close", () => {
      console.log(`[proxy] ${path} client disconnected`);
      upstream.close();
    });

    client.on("error", (err) => {
      console.error(`[proxy] ${path} client error:`, err.message);
      client.close();
    });
  });
});

const PORT = 8765;
server.listen(PORT, () => {
  console.log(`[proxy] Binance WS proxy on ws://localhost:${PORT}`);
  console.log(`[proxy]   /binance-spot -> stream.binance.com`);
  console.log(`[proxy]   /binance-perp -> fstream.binance.com`);
});
