# 飞书应用配置清单

本文用于第二阶段沙箱联调。不要把 App Secret、验证令牌、真实表格 ID 或财务数据提交到 Git。

## 1. 创建企业自建应用

1. 在飞书开放平台创建企业自建应用并启用机器人。
2. 创建应用版本，将可用范围限制为参与试运行的销售、采购、财务和老板。
3. 由企业管理员审批并发布应用。

鉴权使用企业自建应用的 `tenant_access_token`：

`POST https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal`

## 2. 开通能力与权限

在权限管理中申请满足以下能力的最小权限：

- 以应用身份发送消息。
- 接收用户发给机器人的单聊消息。
- 接收群聊中提及机器人的消息。
- 读取发送者的 Open ID，用于角色与数据范围判断。
- 读取和写入指定多维表格及其记录。
- 读取指定报销审批定义和审批实例。

应用可见范围和通讯录权限范围均应限制在试运行人员，不申请全公司通讯录权限。

## 3. 配置事件订阅

1. 订阅方式选择“使用长连接接收事件”。
2. 启动服务后点击“验证”，确认飞书显示连接成功。
3. 以应用身份订阅消息事件 `im.message.receive_v1` 和审批实例状态事件 `approval_instance`。
4. 审批事件仅处理状态为 `APPROVED` 且审批定义代码与部署配置一致的实例。
5. HTTPS 回调 `/feishu/events` 仅作为兼容回退方案；启用前需设置 Verification Token，第一期不启用 Encrypt Key。

## 4. 创建多维表格

创建一个财务专用多维表格，包含以下十二张表：

1. `customers`：客户档案
2. `suppliers`：供应商档案
3. `sales`：销售业务
4. `purchases`：采购业务
5. `expenses`：报销费用
6. `transactions`：资金流水
7. `allocations`：收付款核销
8. `fxRates`：汇率
9. `audit`：关账与审计
10. `receivables`：应收汇总
11. `payables`：应付汇总
12. `profitSummary`：利润汇总

字段名必须与 `src/feishu/table-map.ts` 保持一致。销售表还需增加 `receivedAmount`、`receivableBalance`、`collectionStatus`、`lastReceivedOn`、`lastSettlementId`；采购表增加 `paidAmount`、`payableBalance`、`paymentStatus`、`lastPaidOn`、`lastSettlementId`。`lastSettlementId` 用于快速识别最近结算；每笔结算的完整重试凭据保存在 `allocations` 表的 `businessId=SETTLEMENT-{操作编号}` 记录中。

报表阶段三张汇总表字段：

- `receivables`：`businessId`、`sourceBusinessId`、`customerId`、`originalAmount`、`settledAmount`、`balance`、`dueOn`、`age`、`status`、`updatedAt`
- `payables`：`businessId`、`sourceBusinessId`、`supplierId`、`originalAmount`、`settledAmount`、`balance`、`dueOn`、`age`、`status`、`updatedAt`
- `profitSummary`：`businessId`、`periodType`、`period`、`revenue`、`directCost`、`expense`、`profit`、`margin`、`updatedAt`
- `allocations` 需支持结算流水字段 `previousAmount`、`nextAmount`、`createdAt`、`appliedAt`。

表格创建后，将前九张业务表的逻辑表名和真实 Table ID 组成 JSON，写入 `FEISHU_TABLE_IDS_JSON`；将三张报表表的 Table ID 组成 JSON，写入 `FINANCE_REPORT_TABLE_IDS_JSON`。未配置后者时，登记和审核仍可用，但“刷新报表”会返回未配置提示。

## 5. 部署环境变量

```dotenv
FEISHU_APP_ID=由飞书开放平台生成
FEISHU_APP_SECRET=仅保存在部署环境
FEISHU_VERIFICATION_TOKEN=仅保存在部署环境
FEISHU_BASE_APP_TOKEN=财务多维表格的 App Token
FEISHU_EXPENSE_APPROVAL_CODE=指定报销审批定义代码
FINANCE_FOUNDERS_JSON=["两位创始人的飞书 open_id"]
FINANCE_IDEMPOTENCY_DIR=Hermes 单实例可持久化目录
FEISHU_TABLE_IDS_JSON={"customers":"tbl_x","suppliers":"tbl_x","sales":"tbl_x","purchases":"tbl_x","expenses":"tbl_x","transactions":"tbl_x","allocations":"tbl_x","fxRates":"tbl_x","audit":"tbl_x"}
FINANCE_REPORT_TABLE_IDS_JSON={"receivables":"tbl_x","payables":"tbl_x","profitSummary":"tbl_x"}
```

## 6. 报销审批表单

新建报销审批，至少包含以下稳定字段名称：

- 金额
- 币种
- 费用类别
- 发生日期
- 收款人
- 付款账户
- 发票状态
- 附件或无附件说明

审批通过只生成 `pending_finance_review` 记录，仍由财务复核后入账。

第一期部署约束为单个 Hermes Agent 实例，`FINANCE_IDEMPOTENCY_DIR` 必须位于重启后仍保留的本地目录。若未来部署多个实例，必须把事件锁迁移到共享的事务型存储后才能扩容。

## 7. 联调验收

- App ID 和 App Secret 能换取 tenant token。
- 机器人 challenge 验证成功，并能收到单聊测试消息。
- 销售只能创建销售草稿，采购只能创建采购草稿。
- 相同事件 ID 重试不会产生重复草稿。
- 报销审批通过后生成待财务审核费用记录。
- 老板只有只读权限，Agent 无审核、核销或关账权限。
- Git 仓库中不存在真实密钥、表格 ID 和财务数据。

## 8. 公网部署

生产事件通道使用飞书官方长连接。公网保留兼容回调入口
`https://cw.panvetortex.com/feishu/events`，健康检查为
`https://cw.panvetortex.com/health`。服务器目录使用
`/opt/trade-finance-agent`，密钥只写入 `deploy/.env` 并设置为 `600`。

部署命令：

```bash
cd /opt/trade-finance-agent/deploy
docker compose up -d --build
docker compose ps
```

应用加入现有 Caddy 的 `deploy_default` 网络，不直接映射公网端口。
将 `deploy/Caddyfile.fragment` 追加到现有 Caddyfile 后，必须先执行
`caddy validate`，验证通过才 reload。

## 官方参考

- [飞书开放平台：tenant_access_token](https://open.feishu.cn/document/server-docs/authentication-management/access-token/tenant_access_token_internal)
- [飞书开放平台](https://open.feishu.cn/document/)
