# 攻城·绊马索 · 异地联机版（1v1）

这是原《攻城·绊马索》网页版的联机分支：房主执蓝、客人执红，各用一台设备；索位、手牌、侦察结果只在本机显示。

## 本地运行

```bash
cd 攻城绊马索_联机版
npm install
npm start
```

如果本机 `npm install` 报 `EPERM`（npm 缓存里有 root 文件），改用：

```bash
npm install --cache /tmp/npm-cache
```

浏览器打开 `http://localhost:8787`。一方点「异地联机」→「创建房间」，把 4 位房间码发给另一方；另一方「加入房间」即可。房主先布蓝索，客人布红索，然后蓝方先出拳。

同一台电脑也可以用两个浏览器窗口测试（一个正常窗口 + 一个无痕窗口）。

## 已实现

- 房间创建/加入、4 位房间码、断线通知。
- 房主权威：只有房主跑完整规则，客人发动作、收过滤后的快照。
- 布索、随机布阵、出拳、宣告、侦察/远程选择。
- 私密信息过滤：布索层号、索位、侦察结果、手牌不进对方快照/战报。
- 1v1（2 人）。4/6/8 人联机暂未开放（界面会提示），本地人机/热座仍可玩 4/6/8 人。
- v3 规则：三区各 1 颗绊马索、敌索后退 10 格、己方索停索格震动、每队每局 1 次加倍。

## 免费部署（Render，推荐）

这个服务是 Node 长连接（静态页 + WebSocket），**不能直接丢到 Vercel/Netlify**；用支持 WebSocket 的 Node 托管。当前最省事的是 Render 免费 Web Service。

### 一次性部署

1. 把整个 `攻城绊马索_联机版/` 推到 GitHub（私有仓库也行）。
2. 打开 [Render Dashboard](https://dashboard.render.com/) → **New +** → **Blueprint**，选这个仓库；Render 会读根目录的 `render.yaml`。
   - 如果不用 Blueprint：**New + → Web Service**，Runtime 选 Node，Build Command `npm ci --omit=dev`，Start Command `npm start`，Plan 选 Free，Health Check Path `/healthz`。
3. 等 1–3 分钟构建；拿到 `https://<服务名>.onrender.com`。
4. 第一次打开会唤醒免费实例，约 30–60 秒；之后创建房间，把 4 位码发给朋友。

### 免费版的真实限制

- **15 分钟没有入站流量就休眠**；Render 明确把 WebSocket 消息也算入站流量，所以对局中一般不会睡，但两局之间闲置会睡。休眠/重启后房间状态（内存里的 `rooms`）会丢。
- 冷启动约 1 分钟；第一个打开的人会看到 Render 的加载页，等它起来再建房。
- 免费实例是单实例；不要开多实例，否则房间不共享。
- 4 位房号、没有登录/限流/重连；**只发给朋友，不要当公开大厅**。公开链接可能被扫房号。
- 免费额度/政策以 Render 当前页面为准：[Deploy for Free](https://render.com/docs/free)、[WebSocket 计流说明](https://render-www.onrender.com/changelog/free-web-services-now-remain-active-while-receiving-websocket-messages)。

### 部署后自检

```bash
curl https://<服务名>.onrender.com/healthz
# 应返回 ok

curl -I https://<服务名>.onrender.com/
# 应返回 200，Content-Type: text/html
```

再用两个浏览器（一个正常 + 一个无痕）打开站点，创建/加入房间，确认能布索、出拳。异地朋友用手机流量打开同一个 https 地址即可；WebSocket 会自动走 `wss://`。

### 临时试玩（不部署）

不想先上 Render，可以本机开服务后用内网穿透给朋友：

```bash
npm start
# 另开终端，任选一个：
npx localtunnel --port 8787
# 或
cloudflared tunnel --url http://localhost:8787
```

把穿透给出的 https 地址发朋友。隧道关了就失效；WebSocket 是否能穿透取决于隧道服务，正式用还是 Render。

## 文件

- `index.html` / `main.js`：原游戏 + 联机模式。
- `online.js`：联机客户端（房间、快照、远程选择）。
- `server.js`：静态站点 + WebSocket 房间中继（端口 8787）。
- `package.json`：依赖 `ws`。
- `render.yaml`：Render 免费 Web Service 的 Blueprint 配置（`/healthz` 健康检查）。
