const WebSocket = require('ws');

// Đọc danh sách token cách nhau bởi dấu phẩy từ biến môi trường TOKENS
const TOKENS = (process.env.TOKENS || '')
  .split(',')
  .map((t) => t.trim())
  .filter(Boolean);

const GUILD_ID = (process.env.GUILD_ID || '').trim();
const CHANNEL_ID = (process.env.CHANNEL_ID || '').trim();

if (!TOKENS.length || !GUILD_ID || !CHANNEL_ID) {
  console.error('Thiếu TOKENS, GUILD_ID hoặc CHANNEL_ID trong Variables!');
  process.exit(1);
}

const GATEWAY_URL = 'wss://gateway.discord.gg/?v=10&encoding=json';

function startVoiceClient(token, idx) {
  const tag = `[Acc ${idx + 1}]`;
  let ws;
  let heartbeatTimer = null;
  let reconnectTimer = null;
  let seq = null;
  let alive = true;

  function sendJson(data) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(data));
    }
  }

  function joinVoice() {
    sendJson({
      op: 4,
      d: {
        guild_id: GUILD_ID,
        channel_id: CHANNEL_ID,
        self_mute: false,
        self_deaf: false,
      },
    });
    console.log(`${tag} Đã gửi lệnh vào voice (không tắt loa/mic).`);
  }

  function connect() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }

    ws = new WebSocket(GATEWAY_URL);

    ws.on('open', () => {
      console.log(`${tag} Đã kết nối Gateway.`);
    });

    ws.on('message', (raw) => {
      let payload;
      try {
        payload = JSON.parse(raw);
      } catch {
        return;
      }

      const { op, t, s, d } = payload;
      if (s !== null && s !== undefined) seq = s;

      // Nhận heartbeat interval -> bắt đầu gửi heartbeat + identify
      if (op === 10) {
        const interval = d.heartbeat_interval;
        alive = true;

        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = setInterval(() => {
          if (!alive) {
            console.log(`${tag} Mất ACK heartbeat, reconnect...`);
            ws.terminate();
            return;
          }
          alive = false;
          sendJson({ op: 1, d: seq });
        }, interval);

        // Identify tối giản (intents: 0 để đỡ tốn băng thông/egress)
        sendJson({
          op: 2,
          d: {
            token,
            intents: 0,
            properties: {
              os: 'linux',
              browser: 'chrome',
              device: 'desktop',
            },
            presence: {
              status: 'online',
              since: 0,
              activities: [],
              afk: false,
            },
          },
        });
      }

      // Heartbeat ACK
      if (op === 11) {
        alive = true;
      }

      // Server yêu cầu reconnect
      if (op === 7 || op === 9) {
        console.log(`${tag} Gateway yêu cầu reconnect (op ${op}).`);
        ws.close();
      }

      // Đã đăng nhập thành công -> vào kênh voice
      if (t === 'READY') {
        console.log(`${tag} Online: ${d.user.username}`);
        joinVoice();
      }
    });

    ws.on('close', (code) => {
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      console.log(`${tag} Đứt kết nối (${code}), thử lại sau 10s...`);
      reconnectTimer = setTimeout(connect, 10_000);
    });

    ws.on('error', (err) => {
      console.error(`${tag} Lỗi WS:`, err.message);
    });
  }

  connect();
}

TOKENS.forEach((token, i) => {
  // Khởi động lệch nhau 2s tránh spam
  setTimeout(() => startVoiceClient(token, i), i * 2000);
});
