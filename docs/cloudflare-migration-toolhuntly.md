# Vercel → Cloudflare 迁移步骤文档（toolhuntly / Mkdirs）

> 项目：toolhuntly（Mkdirs 模板，Next.js 14.2.35）
> 迁移目标：Cloudflare Workers
> 整理日期：2026-12-02
> 依据：OpenNext 官方文档（2026-11-13 版）+ 本项目代码实测（2026-12-02）
> 参照：[cloudflare-migration.md](./cloudflare-migration.md)（imvids 项目八阶段路子）、[Vercel换Cloudflare全过程复盘.md](./Vercel换Cloudflare全过程复盘.md)

---

## 一、背景与现状

### 触发原因

- 参照 imvids 项目迁移路子，Vercel 侧成本/限额压力（Fluid Compute CPU 超限风险）。

### 与 imvids 的体系差异（迁移方案不同的根源）

| | imvids（ShipAny） | 本项目（Mkdirs） |
|---|---|---|
| Next 版本 | 16.0.7（硬阻塞，降级 15.5.5） | **14.2.35（官方 Stable 支持，无需降级）** |
| 认证 | better-auth | NextAuth v5 beta.18（JWT 会话） |
| 数据层 | Drizzle + Postgres → 需 Hyperdrive | **Sanity CMS，纯 HTTPS API，无自有数据库** |
| 文件存储 | 自建 R2 provider → 需配 r2_domain | 上传直传 Sanity assets（HTTPS），零改动 |
| 支付 | 多通道 webhook | Stripe webhook（需改异步验签，唯一代码改动） |

### 现状评估结论（2026-12-02 实测）

- ✅ `src/middleware.ts` 存在且为标准 Next 14 命名，无 imvids 的 proxy.ts 静默忽略问题。
- ✅ 全 src 无 Node 内置模块直引（fs/path/crypto/child_process/os 均无）。
- ✅ og 图路由（`/api/og`）使用 `next/og`，无 `runtime = "edge"` 导出，OpenNext 兼容。
- ✅ 上传（`/api/upload-image`）、邮件（Resend）、AI（Vercel AI SDK 多 provider）、Microlink、OpenPanel 均为 HTTPS 外呼，Workers 兼容。
- ⚠️ 登录用 bcryptjs（纯 JS 哈希，CPU 密集）——免费版 10ms CPU 大概率不够，按 **Workers Paid（$5/月）** 预算（imvids 同款坑）。
- ⚠️ Worker 包体限制：免费 3MiB / 付费 10MiB（gzip）。本项目依赖重（Sanity 全家桶 + 4 个 AI provider + Stripe + Resend），**实际包体未核实，首次构建后需实测**。
- ⚠️ auth.config.ts 的 `trustHost` 处于注释状态——部署到 CF 反代后需设 `AUTH_TRUST_HOST=true`（对应 imvids 的 trustedOrigins 坑）。
- ❌ `open-next.config.ts` 不存在，需补建。
- ❌ `@opennextjs/cloudflare` 与 `wrangler` 未安装，需补装。

**结论：无硬阻塞，比 imvids 改造量更小。**

---

## 二、阶段一：前置决策

- [ ] 确认迁移动机成立：Vercel Pro（约 $20/月）vs CF Workers Paid（$5/月）。
- [x] ~~接受 bcryptjs CPU 开销 → 直接上 Paid 计划~~ **已完成**：Workers Paid 已开通（2026-12-02），免费版 10ms CPU 限制不再适用（Paid 默认 30s CPU/请求，bcrypt 开销远够用）。
- [ ] Next 14.2.35 不动（14.2.35+ 为适配器稳定支持下限，勿为「升级」而升级；升 15/16 须重评兼容性）。
- [ ] 确定迁移时间点，切换期间保持 Vercel 旧站在线。

## 三、阶段二：环境准备

- [ ] Cloudflare 账号可用，能创建 Workers 项目（Paid 计划已开）。
- [ ] 从当前主分支创建新分支 `cf`，所有适配改动隔离在该分支；`main` 分支不动（保护 Vercel 现有生产）。

## 四、阶段三：代码适配

- [ ] 安装适配器（**必须 scoped 包**；npm 上无 @opennextjs 前缀的 `opennextjs-cloudflare` 是安全占位包，装了等于没装）：
  ```
  pnpm add -D @opennextjs/cloudflare wrangler
  ```
  wrangler 要求 ≥3.99.0。
- [ ] 新建根目录 `open-next.config.ts`：
  ```ts
  import { defineCloudflareConfig } from "@opennextjs/cloudflare";
  export default defineCloudflareConfig({
    // 缓存可选：接 R2 incremental cache 需先建 R2 桶，不配也能跑
  });
  ```
- [ ] `next.config.mjs` 末尾加本地开发集成：
  ```ts
  import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
  initOpenNextCloudflareForDev();
  ```
- [ ] `package.json` scripts 追加：
  ```json
  "cf:preview": "opennextjs-cloudflare build && opennextjs-cloudflare preview",
  "cf:deploy": "opennextjs-cloudflare build && opennextjs-cloudflare deploy",
  "cf:typegen": "wrangler types --env-interface CloudflareEnv cloudflare-env.d.ts"
  ```
  现有 `build: "next build"` 保持不变（适配器会调用它）。
- [ ] **唯一代码改动**：`src/app/api/webhook/route.ts` Stripe 验签改异步——Workers 上 Stripe 官方要求：
  ```ts
  import Stripe from "stripe";
  // lib/stripe.ts 创建实例时传 crypto provider：
  const stripe = new Stripe(key, {
    httpClient: Stripe.createSubtleCryptoProvider(),
  });
  // webhook 路由改用：
  event = await stripe.webhooks.constructEventAsync(
    body, signature, process.env.STRIPE_WEBHOOK_SECRET,
  );
  ```
- [ ] `.gitignore` 加 `.open-next`。
- [ ] `public/_headers` 加静态资源缓存：
  ```
  /_next/static/*
    Cache-Control: public,max-age=31536000,immutable
  ```
- [ ] `pnpm install` 后跑 `tsc` 确认类型无错误；有报错逐个处理，不静默跳过。

## 五、阶段四：配置文件

- [ ] 新建 `wrangler.jsonc`（本项目无数据库/存储绑定，比 imvids 薄很多）：
  ```jsonc
  {
    "$schema": "node_modules/wrangler/config-schema.json",
    "main": ".open-next/worker.js",
    "name": "toolhuntly",
    "compatibility_date": "2025-05-05",
    "compatibility_flags": ["nodejs_compat"],
    "assets": { "directory": ".open-next/assets", "binding": "ASSETS" },
    "services": [{ "binding": "WORKER_SELF_REFERENCE", "service": "toolhuntly" }]
  }
  ```
  仓库只放非敏感配置；首次部署前不配 R2 incremental cache（要配再建桶回填 `NEXT_INC_CACHE_R2_BUCKET`）。
- [ ] 新建 `.dev.vars`（本地 preview 用）：`NEXTJS_ENV=development`。
- [ ] **构建变量 vs 运行时变量分清（imvids 教训）**：`NEXT_PUBLIC_*`（约 14 个：APP_URL、SANITY_*、STRIPE price、统计类）是编译期注入，必须放 CF **构建变量**；运行时变量（SANITY_API_TOKEN、AUTH_SECRET、STRIPE_API_KEY、RESEND_*、AI keys、DISCORD_WEBHOOK_URL）放控制台变量。
- [ ] 设 `AUTH_TRUST_HOST=true`（运行时变量）。
- [ ] 构建命令需显式 `pnpm install && pnpm build`（Git 集成构建环境跑适配器：`pnpm cf:build` = `opennextjs-cloudflare build`）。

## 六、阶段五：首次部署与验证

**部署方式直接复用 imvids 结论：本地 wrangler deploy 在代理环境大包静默挂起，不走本地部署，直接 CF Git 集成（Workers Builds）。**

- [ ] CF 控制台 Workers → 连接 GitHub 仓库，生产分支 `cf`，push 自动构建。
- [ ] 构建变量里配齐全部 `NEXT_PUBLIC_*`。
- [ ] 先本地 `pnpm cf:preview` 验证 build 通过 + Workers 运行时冒烟（免费版 CPU 不够属预期，Paid 已开）。
- [ ] 用部署地址逐项跑通核心流程：
  - [ ] 首页 / 搜索 / 分类 / tag / collection / item 详情渲染
  - [ ] 多语言切换（next-intl，含 /zh 301 跳 /zh-CN）
  - [ ] 注册 / 登录（GitHub OAuth / Google OAuth / 邮箱密码，bcrypt 路径必测）/ 回调
  - [ ] 提交收录 / edit / publish 流程
  - [ ] Stripe checkout + webhook（`checkout.session.completed` 落 Sanity order）
  - [ ] `/studio` Sanity Studio 打开与登录
  - [ ] 图片上传（`/api/upload-image` → Sanity assets）
  - [ ] og 图（`/api/og`）生成正常
  - [ ] newsletter 订阅 / 邮件发送（Resend）
  - [ ] drafts 模式（Sanity visual editing）
- [ ] CF 控制台 Observability → Live 看实时日志排查。
- [ ] **实测 Worker 包体**（3MiB/10MiB gzip 限制），超限用动态 import 拆分（Sanity server 端依赖优先）。

## 七、阶段六：数据库与存储

**本项目无自有数据库、无自有文件存储，本阶段整体跳过**（无 Hyperdrive、无 R2、无 db:push/migrate）。

## 八、阶段七：域名切换

- [ ] 域名 NS 托管到 Cloudflare（自带 DNS / SSL / CDN）。
- [ ] Workers 项目 Settings → Domains & Routers → Add Custom Domain。
- [ ] 切换前旧 DNS TTL 调低（如 300 秒），加快回切。
- [ ] 切换期间保持 Vercel 旧站在线，避免 SEO 中断。

## 九、阶段八：验证与回滚

- [ ] 正式域名上线后完整重复阶段五清单。
- [ ] 保留 Vercel 项目 1–2 天作回滚预案；异常时 DNS 切回 Vercel。
- [ ] 验证通过后 Vercel 项目下线 / 暂停，订阅按需退订。
- [ ] 观察一周 Workers 用量与费用（Workers Paid 已开通，CPU 风险已解除，仅需常规盯用量与费用）。

## 十、本项目特有的三处外部配置（imvids 没有的）

1. **Sanity CORS**：sanity.io/manage → 项目 → API → CORS origins，加新域名（否则 Studio 探测 / 草稿预览被拦）。
2. **OAuth 回调地址**：GitHub / Google OAuth App 的 callback URL 更新为新域名（对应 imvids 的 better-auth trustedOrigins 位置）。
3. **Stripe webhook 地址**：Stripe 后台 webhook endpoint 更新为新域名。

## 十一、日后换环境/重建的快速核对清单

- [ ] Next 保持 14.2.35（适配器稳定支持 14.2.35+，升级先查兼容表）
- [ ] `@opennextjs/cloudflare`（scoped，勿装占位包）+ `wrangler ≥3.99`
- [ ] `open-next.config.ts` 存在
- [ ] `wrangler.jsonc` 含 `nodejs_compat`、`compatibility_date ≥2025-05-05`
- [ ] Stripe webhook 用 `constructEventAsync` + `SubtleCryptoProvider`
- [ ] `AUTH_TRUST_HOST=true`
- [ ] `NEXT_PUBLIC_*` 全在构建变量
- [ ] 部署走 Git 集成（勿本地 wrangler deploy）
- [ ] Sanity CORS / OAuth callback / Stripe webhook 三处指向当前域名
- [ ] 无数据库/存储绑定（Sanity 全走 HTTPS，跳过 Hyperdrive/R2）
