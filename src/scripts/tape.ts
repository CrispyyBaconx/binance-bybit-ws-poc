const MAX_ROWS = 200;

const feedIds = ["binance-spot", "binance-perp", "bybit-spot", "bybit-perp"] as const;
type FeedId = (typeof feedIds)[number];

const feeds = Object.fromEntries(
	feedIds.map((id) => [
		id,
		{
			tape: document.getElementById(`tape-${id}`) as HTMLTableSectionElement,
			status: document.getElementById(`status-${id}`)!,
			count: document.getElementById(`count-${id}`)!,
			total: 0,
		},
	])
) as Record<FeedId, { tape: HTMLTableSectionElement; status: HTMLElement; count: HTMLElement; total: number }>;

interface Trade {
	time: number;
	price: string;
	size: string;
	side: "buy" | "sell";
}

function formatTime(ts: number): string {
	const d = new Date(ts);
	return d.toLocaleTimeString("en-US", {
		hour12: false,
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		fractionalSecondDigits: 3,
	} as Intl.DateTimeFormatOptions);
}

function addTrade(feedId: FeedId, t: Trade) {
	const feed = feeds[feedId];
	const row = document.createElement("tr");
	row.className = t.side;
	row.innerHTML = `
		<td class="mono">${formatTime(t.time)}</td>
		<td class="mono r">${t.price}</td>
		<td class="mono r">${t.size}</td>
		<td class="side-cell">${t.side.toUpperCase()}</td>
	`;
	feed.tape.prepend(row);
	feed.total++;
	feed.count.textContent = feed.total.toLocaleString();
	while (feed.tape.rows.length > MAX_ROWS) {
		feed.tape.deleteRow(feed.tape.rows.length - 1);
	}
}

// --- Reconnect with exponential backoff ---

const backoff: Record<string, number> = {};

function reconnect(feedId: string, fn: () => void) {
	const delay = backoff[feedId] = Math.min((backoff[feedId] || 1000) * 2, 30000);
	setTimeout(fn, delay);
}

function setStatus(feedId: FeedId, online: boolean) {
	const el = feeds[feedId].status;
	if (online) {
		el.classList.replace("off", "on");
		backoff[feedId] = 0;
	} else {
		el.classList.replace("on", "off");
	}
}

// --- Binance feeds (via local proxy for origin spoofing) ---

function parseBinanceTrade(feedId: FeedId, data: string) {
	const d = JSON.parse(data);
	addTrade(feedId, {
		time: d.T,
		price: parseFloat(d.p).toFixed(2),
		size: parseFloat(d.q).toFixed(5),
		side: d.m ? "sell" : "buy",
	});
}

function connectBinanceSpot() {
	const ws = new WebSocket("ws://localhost:8765/binance-spot");
	ws.onopen = () => setStatus("binance-spot", true);
	ws.onmessage = (ev) => parseBinanceTrade("binance-spot", ev.data);
	ws.onclose = () => { setStatus("binance-spot", false); reconnect("binance-spot", connectBinanceSpot); };
	ws.onerror = () => ws.close();
}

function connectBinancePerp() {
	const ws = new WebSocket("ws://localhost:8765/binance-perp");
	ws.onopen = () => setStatus("binance-perp", true);
	ws.onmessage = (ev) => parseBinanceTrade("binance-perp", ev.data);
	ws.onclose = () => { setStatus("binance-perp", false); reconnect("binance-perp", connectBinancePerp); };
	ws.onerror = () => ws.close();
}

// --- Bybit feeds (direct connection) ---

function connectBybit(feedId: FeedId, endpoint: string) {
	const ws = new WebSocket(endpoint);
	ws.onopen = () => {
		setStatus(feedId, true);
		ws.send(JSON.stringify({ op: "subscribe", args: ["publicTrade.BTCUSDT"] }));
	};
	ws.onmessage = (ev) => {
		const msg = JSON.parse(ev.data);
		if (msg.topic !== "publicTrade.BTCUSDT") return;
		for (const d of msg.data) {
			addTrade(feedId, {
				time: d.T,
				price: parseFloat(d.p).toFixed(2),
				size: parseFloat(d.v).toFixed(5),
				side: d.S === "Buy" ? "buy" : "sell",
			});
		}
	};
	ws.onclose = () => { setStatus(feedId, false); reconnect(feedId, () => connectBybit(feedId, endpoint)); };
	ws.onerror = () => ws.close();
}

// --- Start all feeds ---

connectBinanceSpot();
connectBinancePerp();
connectBybit("bybit-spot", "wss://stream.bybit.com/v5/public/spot");
connectBybit("bybit-perp", "wss://stream.bybit.com/v5/public/linear");
