# 财务 Agent 公网 Webhook 部署设计

## 目标

在阿里云轻量应用服务器 `39.106.180.229` 上部署独立的财务 Agent 容器，通过 `https://cw.panvetortex.com` 接收飞书事件，并与现有 Caddy 和其他项目共存。

## 架构

- Node.js 原生 HTTP 服务暴露 `GET /health` 与 `POST /feishu/events`。
- HTTP 入口限制 JSON 请求体大小为 1 MiB，格式或令牌错误返回 400，未捕获错误返回 500。
- 容器仅加入现有反向代理 Docker 网络，不直接发布公网端口。
- 现有 Caddy 增加 `cw.panvetortex.com` 站点，并反向代理到 `trade-finance-agent:3000`。
- 飞书密钥仅保存在服务器 `/opt/trade-finance-agent/deploy/.env`，不得写入镜像、Git 或日志。
- 审批事件接入现有 `syncExpenseApproval`；消息事件在业务命令解析器完成前只记录事件元数据，不记录消息正文，也不自动入账。

## 部署安全

- 不覆盖现有 Caddy 配置，修改前创建带时间戳备份。
- 容器以非 root 用户运行，设置 `restart: unless-stopped` 和健康检查。
- HTTPS 由现有 Caddy 自动申请和续期。
- 上线前通过本地测试、容器健康检查和公网 `/health` 三层验证。

## 验收

- `https://cw.panvetortex.com/health` 返回 200 和 `{"status":"ok"}`。
- 飞书 URL verification challenge 能原样返回 challenge。
- 无效令牌不会进入业务处理函数。
- 服务器重启后容器自动恢复。

