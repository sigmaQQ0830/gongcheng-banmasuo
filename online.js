"use strict";
/* 异地联机（1v1）：房主权威，客人薄客户端。依赖 main.js 的全局函数与状态。 */
const Online = (() => {
  let ws = null;
  let roomN = 2;
  let roomCode = "";
  let role = null;          // "host" | "guest"
  let promptSeq = 0;
  const promptResolvers = new Map();

  const status = msg => { const el = $("onlineStatus"); if (el) el.textContent = msg; };
  const send = obj => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };

  function wsUrl() {
    if (location.protocol === "file:") return "ws://localhost:8787";
    return (location.protocol === "https:" ? "wss://" : "ws://") + location.host;
  }

  function connect() {
    if (ws && ws.readyState === 1) return Promise.resolve();
    return new Promise((resolve, reject) => {
      let sock;
      try { sock = new WebSocket(wsUrl()); } catch (e) { reject(new Error("无法创建连接")); return; }
      ws = sock;
      const timer = setTimeout(() => { try { sock.close(); } catch (_) {} reject(new Error("连接超时，请确认服务已启动")); }, 6000);
      sock.onopen = () => { clearTimeout(timer); resolve(); };
      sock.onerror = () => { clearTimeout(timer); reject(new Error("连不上服务器")); };
      sock.onmessage = ev => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch (_) { return; }
        handle(msg);
      };
      sock.onclose = () => { if (!S || S.phase !== "over") status("连接已断开"); };
    });
  }

  function handle(msg) {
    if (!msg || !msg.type) return;
    if (msg.type === "created") { roomCode = msg.code; status("房间 " + roomCode + " 已创建，等待朋友加入…"); }
    else if (msg.type === "joined") { roomCode = msg.code || roomCode; status("已加入房间，等待房主开始…"); }
    else if (msg.type === "peer") { startHost(); }
    else if (msg.type === "start") { startGuest(msg.n); }
    else if (msg.type === "relay") { handleRelay(msg.payload); }
    else if (msg.type === "left") {
      status("对方已离开房间");
      showInfo("联机中断", "对方已经离开房间。", [{ label: "知道了", value: "ok" }]);
    } else if (msg.type === "error") {
      status(msg.message || "服务器返回错误");
    }
  }

  function startHost() {
    if (role) return;
    role = "host";
    initGame(roomN, "online", "blue");
    S.onlineRole = "host"; S.onlineCode = roomCode;
    closeModal();
    banner("联机对局", true);
    send({ type: "relay", payload: { kind: "start", n: roomN } });
    onlinePush();
  }

  function startGuest(n) {
    if (role) return;
    role = "guest";
    initGame(n || roomN, "online", "red");
    S.onlineRole = "guest"; S.onlineCode = roomCode;
    closeModal();
    banner("联机对局", true);
  }

  function handleRelay(p) {
    if (!p || !p.kind) return;
    if (p.kind === "start") { startGuest(p.n); return; }
    if (p.kind === "snapshot") { onlineApplySnapshot(p.snap); return; }
    if (p.kind === "action") { onlineHandleAction(p.action, p.payload); return; }
    if (p.kind === "prompt") { answerPrompt(p); return; }
    if (p.kind === "promptResponse") { resolvePrompt(p.id, p.value); return; }
    if (p.kind === "scoutResult") {
      showInfo("裁判密报 · " + teamCn(p.team) + "队",
        "第 " + p.pos + " 层：" + (p.has ? "有对方的索" : "无对方的索") + "。<br><span style='font-size:12px;color:#7a6747'>是否对外宣布，由本队自行决定。</span>",
        [{ label: "记下了", value: "ok" }]);
      return;
    }
    if (p.kind === "gameOver") {
      showInfo("终 局",
        "<div style='font-size:16px;line-height:2'>" + p.reason + "<br>最终比分　蓝 <b style='color:#1c3d6e'>" + p.score.blue + "</b> : <b style='color:#a3332a'>" + p.score.red + "</b> 红<br><span style='font-size:12px;color:#7a6747'>共进行 " + p.round + " 轮</span></div>",
        [{ label: "回到开始", value: "ok" }]).then(() => {
          $("overlay").classList.remove("hide");
          $("startScreen").querySelector(".desc").innerHTML = "上一局：" + p.reason + "<br>" + START_DESC;
          S = null;
        });
    }
  }

  function answerPrompt(p) {
    if (p.ask === "choice") {
      askChoice(p.title, p.desc, p.opts).then(v => send({ type: "relay", payload: { kind: "promptResponse", id: p.id, value: v } }));
    } else if (p.ask === "layer") {
      askLayer(p.title, p.desc, p.min, p.max).then(v => send({ type: "relay", payload: { kind: "promptResponse", id: p.id, value: v } }));
    }
  }

  function resolvePrompt(id, value) {
    const r = promptResolvers.get(id);
    if (r) { promptResolvers.delete(id); r(value); }
  }

  function remotePrompt(payload) {
    return new Promise(resolve => {
      const id = ++promptSeq;
      promptResolvers.set(id, resolve);
      send({ type: "relay", payload: Object.assign({ id }, payload) });
    });
  }

  function askRemoteChoice(team, title, desc, opts) {
    return remotePrompt({ kind: "prompt", ask: "choice", title, desc, opts });
  }
  function askRemoteLayer(team, title, desc, min, max) {
    return remotePrompt({ kind: "prompt", ask: "layer", title, desc, min, max });
  }

  function openLobby() {
    role = null; roomCode = ""; promptResolvers.clear();
    openModal();
    $("modal").innerHTML =
      "<h2>异地联机 · 1v1</h2><p>房主创建房间，把 4 位房间码发给朋友；朋友加入后，房主执蓝、客人执红。双方各自在自己的屏幕上玩，暗索与手牌只在本机显示。</p>" +
      "<div class='layer-row'><span>房间码</span><input id='roomCodeInput' maxlength='4' placeholder='加入时填 4 位' style='letter-spacing:4px;text-transform:uppercase'></div>" +
      "<div class='foot'><button class='ghost-btn' id='onlineJoin'>加入房间</button><button class='gold-btn' id='onlineCreate'>创建房间</button></div>" +
      "<div id='onlineStatus' style='margin-top:10px;font-size:12px;color:#7a6747;text-align:center'>未连接</div>" +
      "<div class='foot' style='margin-top:10px'><button class='ghost-btn' id='onlineClose'>取消</button></div>";
    $("onlineCreate").onclick = createRoom;
    $("onlineJoin").onclick = joinRoom;
    $("onlineClose").onclick = () => { try { if (ws) ws.close(); } catch (_) {} ws = null; closeModal(); };
    $("roomCodeInput").onkeydown = e => { if (e.key === "Enter") joinRoom(); };
  }

  async function createRoom() {
    status("正在连接服务器…");
    try {
      await connect();
      send({ type: "create" });
      status("正在创建房间…");
    } catch (e) { status(e.message); }
  }

  async function joinRoom() {
    const input = $("roomCodeInput");
    const c = (input ? input.value : "").trim().toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(c)) { status("请输入 4 位房间码"); return; }
    status("正在连接服务器…");
    try {
      await connect();
      send({ type: "join", code: c });
      status("正在加入 " + c + " …");
    } catch (e) { status(e.message); }
  }

  function start(n) {
    roomN = n;
    if (ws) { try { ws.close(); } catch (_) {} ws = null; }
    openLobby();
  }

  function sendAction(action, payload) {
    send({ type: "relay", payload: { kind: "action", action, payload } });
  }
  function sendSnapshot(snap) {
    send({ type: "relay", payload: { kind: "snapshot", snap } });
  }
  function sendScoutResult(team, pos, has) {
    send({ type: "relay", payload: { kind: "scoutResult", team, pos, has } });
  }
  function sendGameOver(reason, winner, score, round) {
    send({ type: "relay", payload: { kind: "gameOver", reason, winner, score, round } });
  }

  return { start, sendAction, sendSnapshot, sendScoutResult, sendGameOver, askRemoteChoice, askRemoteLayer };
})();
