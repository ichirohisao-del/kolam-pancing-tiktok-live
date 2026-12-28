'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer, WebSocket } = require('ws');
let tiktokLib = null;

const PORT = Number(process.env.PORT) || 8080;
const RAW_USERNAME = (process.env.TIKTOK_USERNAME || 'wicrispy').trim().replace(/^@+/, '');
const LIKE_THROTTLE_MS = Math.max(100, Number(process.env.LIKE_THROTTLE_MS) || 250);
const ENABLE_MEMBER_EVENTS = String(process.env.ENABLE_MEMBER_EVENTS || 'false').toLowerCase() === 'true';
const HTML_FILE = path.join(__dirname, 'kolam_pancing_live.html');

// Pemetaan gift TikTok ke tier umpan game (berdasarkan nama atau nilai koin/diamond)
const GIFT_TIERS = [
    { key: 'parfum', label: 'Parfum', minKg: 5, maxKg: 100, keywords: ['parfum', 'perfume', 'corgi', 'lion', 'galaxy', 'whale', 'universe', 'castle', 'sports car', 'dragon'] },
    { key: 'rosa', label: 'Rosa', minKg: 5, maxKg: 50, keywords: ['rosa', 'blossom', 'sakura', 'flower', 'bouquet', 'butterfly', 'donut', 'hat'] },
    { key: 'cinta', label: 'Cinta', minKg: 5, maxKg: 30, keywords: ['cinta', 'love', 'heart', 'finger heart', 'hand heart', 'kiss', 'gg', 'ice cream', 'mic'] },
    { key: 'mawar', label: 'Mawar', minKg: 5, maxKg: 10, keywords: ['mawar', 'rose', 'tiktok'] }
];

function mapGiftToTier(giftName, diamondCount) {
    const normalized = String(giftName || '').toLowerCase();
    for (const tier of GIFT_TIERS) {
        if (tier.keywords.some((kw) => normalized.includes(kw))) {
            return { tier: tier.key, minKg: tier.minKg, maxKg: tier.maxKg };
        }
    }
    if (diamondCount >= 100) return { tier: 'parfum', minKg: 5, maxKg: 100 };
    if (diamondCount >= 20) return { tier: 'rosa', minKg: 5, maxKg: 50 };
    if (diamondCount >= 5) return { tier: 'cinta', minKg: 5, maxKg: 30 };
    return { tier: 'mawar', minKg: 5, maxKg: 10 };
}

function safeUser(data) {
    const user = data?.user || data || {};
    const uniqueId = String(user.displayId || user.uniqueId || data?.uniqueId || 'penonton').slice(0, 32);
    const nickname = String(user.nickname || data?.nickname || uniqueId).slice(0, 24);
    const avatarUrl =
        user.avatarThumb?.urls?.[0] ||
        user.profilePictureUrl ||
        user.profilePicture?.urls?.[0] ||
        data?.profilePictureUrl ||
        '';
    return { uniqueId, nickname, avatarUrl };
}

const state = {
    startedAt: Date.now(),
    tiktokUsername: RAW_USERNAME || null,
    tiktokStatus: RAW_USERNAME ? 'connecting' : 'unconfigured',
    lastError: null,
    roomId: null,
    viewerCount: 0,
    reconnectAttempts: 0,
    totalEventsForwarded: 0,
    chatEventsReceived: 0,
    giftEventsReceived: 0,
    likeEventsReceived: 0
};

// Cache HTML di memori agar efisien dan tidak baca disk berulang kali
let cachedHtml = null;
function loadGameHtml() {
    if (!cachedHtml) {
        cachedHtml = fs.readFileSync(HTML_FILE, 'utf8');
    }
    return cachedHtml;
}

// HTTP Server untuk menyajikan game sekaligus healthcheck cloud (Render / Railway)
const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (reqUrl.pathname === '/health' || reqUrl.pathname === '/status') {
        res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'Access-Control-Allow-Origin': '*'
        });
        res.end(JSON.stringify({
            ok: true,
            uptimeSec: Math.floor((Date.now() - state.startedAt) / 1000),
            wsClients: wss ? wss.clients.size : 0,
            ...state
        }));
        return;
    }

    if (reqUrl.pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
    }

    if (
        reqUrl.pathname === '/' ||
        reqUrl.pathname === '/index.html' ||
        reqUrl.pathname === '/kolam_pancing_live.html'
    ) {
        try {
            const html = loadGameHtml();
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-cache'
            });
            res.end(html);
        } catch (err) {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Gagal memuat kolam_pancing_live.html');
        }
        return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'Not Found' }));
});

// WebSocket Server menumpang di HTTP server yang sama (hemat resource & 1 port)
const wss = new WebSocketServer({ server });

function broadcast(payload) {
    if (wss.clients.size === 0) return;
    const message = JSON.stringify(payload);
    for (const client of wss.clients) {
        if (client.readyState === WebSocket.OPEN) {
            client.send(message);
        }
    }
    state.totalEventsForwarded++;
}

function sendStatus() {
    broadcast({
        type: 'status',
        tiktokUsername: state.tiktokUsername,
        tiktokStatus: state.tiktokStatus,
        viewerCount: state.viewerCount,
        lastError: state.lastError
    });
}

wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => {
        ws.isAlive = true;
    });
    ws.send(JSON.stringify({
        type: 'status',
        tiktokUsername: state.tiktokUsername,
        tiktokStatus: state.tiktokStatus,
        viewerCount: state.viewerCount,
        lastError: state.lastError
    }));
});

// Heartbeat 30 detik agar koneksi mati di cloud/HP langsung dibersihkan
const heartbeatInterval = setInterval(() => {
    for (const ws of wss.clients) {
        if (!ws.isAlive) {
            ws.terminate();
            continue;
        }
        ws.isAlive = false;
        ws.ping();
    }
}, 30000);

// Penggabung (batching) like agar trafik live tinggi tetap enteng
let pendingLikes = 0;
let lastLikeNick = '';
let likeFlushTimer = null;
function queueLike(nickname, count) {
    pendingLikes += Math.max(1, Number(count) || 1);
    if (nickname) lastLikeNick = nickname;
    if (!likeFlushTimer) {
        likeFlushTimer = setTimeout(() => {
            const batch = pendingLikes;
            const nick = lastLikeNick;
            pendingLikes = 0;
            lastLikeNick = '';
            likeFlushTimer = null;
            if (batch > 0) {
                broadcast({ type: 'like', nickname: nick, count: batch });
            }
        }, LIKE_THROTTLE_MS);
    }
}

let tiktokConnection = null;
let reconnectTimer = null;
let isShuttingDown = false;

function scheduleReconnect() {
    if (isShuttingDown || !RAW_USERNAME || reconnectTimer) return;
    state.reconnectAttempts++;
    const delayMs = Math.min(60000, 3000 * Math.pow(1.6, Math.min(state.reconnectAttempts - 1, 6)));
    console.log(`[TikTok] Menghubungkan ulang ke @${RAW_USERNAME} dalam ${Math.round(delayMs / 1000)} detik...`);
    reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connectTikTok();
    }, delayMs);
}

async function connectTikTok() {
    if (!RAW_USERNAME) {
        console.log('[TikTok] TIKTOK_USERNAME belum diisi. Mode simulasi/lokal tetap aktif.');
        state.tiktokStatus = 'unconfigured';
        sendStatus();
        return;
    }

    if (tiktokConnection) {
        try {
            tiktokConnection.removeAllListeners();
            tiktokConnection.disconnect();
        } catch (_) {
            // abaikan error saat cleanup
        }
        tiktokConnection = null;
    }

    state.tiktokStatus = 'connecting';
    sendStatus();

    if (!tiktokLib) {
        tiktokLib = await import('tiktok-live-connector');
    }
    const { TikTokLiveConnection, WebcastEvent, ControlEvent } = tiktokLib;

    const connection = new TikTokLiveConnection(RAW_USERNAME, {
        enableExtendedGiftInfo: true,
        processInitialData: false
    });
    tiktokConnection = connection;

    connection.on(ControlEvent.CONNECTED, (roomState) => {
        state.tiktokStatus = 'connected';
        state.lastError = null;
        state.roomId = roomState?.roomId || null;
        state.reconnectAttempts = 0;
        console.log(`[TikTok] Terhubung ke Live @${RAW_USERNAME} (roomId: ${state.roomId || '-'})`);
        sendStatus();
    });

    connection.on(ControlEvent.DISCONNECTED, () => {
        state.tiktokStatus = 'disconnected';
        console.log(`[TikTok] Terputus dari @${RAW_USERNAME}`);
        sendStatus();
        scheduleReconnect();
    });

    connection.on(ControlEvent.ERROR, (err) => {
        state.lastError = err?.message || String(err);
        console.error(`[TikTok] Error:`, state.lastError);
    });

    connection.on(WebcastEvent.ROOM_USER, (data) => {
        const viewers = Number(data?.total ?? data?.totalUser ?? data?.viewerCount ?? 0);
        if (Number.isFinite(viewers) && viewers >= 0) {
            state.viewerCount = viewers;
            broadcast({ type: 'room', viewerCount: viewers });
        }
    });

    connection.on(WebcastEvent.CHAT, (data) => {
        const u = safeUser(data);
        // tiktok-live-connector v2.6 (proto v3) mengirim teks komentar di `data.content`
        const comment = String(data?.content || data?.comment || '').trim().slice(0, 120);
        if (!comment) return;
        state.chatEventsReceived++;
        console.log(`[TikTok] Chat @${u.uniqueId} (${u.nickname}): ${comment}`);
        broadcast({
            type: 'chat',
            uniqueId: u.uniqueId,
            nickname: u.nickname,
            comment
        });
    });

    connection.on(WebcastEvent.LIKE, (data) => {
        const u = safeUser(data);
        const count = Number(data?.count ?? data?.likeCount ?? 1);
        state.likeEventsReceived += Math.max(1, count);
        queueLike(u.nickname, count);
    });

    connection.on(WebcastEvent.GIFT, (data) => {
        // Hindari spam dobel saat streak gift sedang berjalan (type 1 = streakable)
        const giftType = data?.gift?.type ?? data?.giftType ?? 0;
        const repeatEnd = Boolean(data?.repeatEnd);
        if (giftType === 1 && !repeatEnd) {
            return;
        }

        state.giftEventsReceived++;
        const u = safeUser(data);
        const giftName = String(
            data?.gift?.name ||
            data?.giftDetails?.giftName ||
            data?.giftName ||
            'Gift'
        ).slice(0, 40);
        const diamondCount = Number(
            data?.gift?.diamondCount ||
            data?.giftDetails?.diamondCount ||
            data?.diamondCount ||
            1
        );
        const repeatCount = Math.max(1, Number(data?.repeatCount || 1));
        const mapped = mapGiftToTier(giftName, diamondCount);

        console.log(`[TikTok] Gift @${u.uniqueId} (${u.nickname}): ${giftName} x${repeatCount} (${diamondCount}💎)`);
        broadcast({
            type: 'gift',
            uniqueId: u.uniqueId,
            nickname: u.nickname,
            giftName,
            tier: mapped.tier,
            diamondCount,
            repeatCount,
            minKg: mapped.minKg,
            maxKg: mapped.maxKg
        });
    });

    connection.on(WebcastEvent.FOLLOW, (data) => {
        const u = safeUser(data);
        broadcast({ type: 'follow', uniqueId: u.uniqueId, nickname: u.nickname });
    });

    connection.on(WebcastEvent.SHARE, (data) => {
        const u = safeUser(data);
        broadcast({ type: 'share', uniqueId: u.uniqueId, nickname: u.nickname });
    });

    if (ENABLE_MEMBER_EVENTS) {
        let lastMemberSent = 0;
        connection.on(WebcastEvent.MEMBER, (data) => {
            const now = Date.now();
            if (now - lastMemberSent < 2000) return;
            lastMemberSent = now;
            const u = safeUser(data);
            broadcast({ type: 'member', uniqueId: u.uniqueId, nickname: u.nickname });
        });
    }

    connection.on(WebcastEvent.STREAM_END, () => {
        state.tiktokStatus = 'offline';
        console.log(`[TikTok] Live @${RAW_USERNAME} telah berakhir.`);
        sendStatus();
        scheduleReconnect();
    });

    try {
        await connection.connect();
    } catch (err) {
        state.tiktokStatus = 'offline';
        state.lastError = err?.message || String(err);
        console.warn(`[TikTok] Belum bisa terhubung ke @${RAW_USERNAME}: ${state.lastError}`);
        sendStatus();
        scheduleReconnect();
    }
}

server.listen(PORT, '0.0.0.0', () => {
    console.log(`🎣 Kolam Pancing TikTok Live berjalan di port ${PORT}`);
    console.log(`   - Game URL   : http://localhost:${PORT}/`);
    console.log(`   - Overlay    : http://localhost:${PORT}/?overlay=1`);
    console.log(`   - Healthcheck: http://localhost:${PORT}/health`);
    connectTikTok();
});

function gracefulShutdown(signal) {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`\n[Server] Menerima ${signal}, menutup koneksi...`);
    clearInterval(heartbeatInterval);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (likeFlushTimer) clearTimeout(likeFlushTimer);
    if (tiktokConnection) {
        try {
            tiktokConnection.disconnect();
        } catch (_) {}
    }
    wss.close(() => {
        server.close(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
