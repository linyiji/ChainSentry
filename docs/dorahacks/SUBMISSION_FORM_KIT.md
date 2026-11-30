# ChainSentry · DoraHacks submission form kit

Copy the English values into the BUIDL form. 中文列供核对。The event page presented a human-verification screen, so the checklist follows the supplied field groups. Match fields by label if the signed-in form presents them in a different order. [Event page](https://dorahacks.io/hackathon/reactive-omni-buildathon/detail) · [Organizer’s submission requirements](https://blog.reactive.network/reactive-omni-buildathon-thirty-days-to-find-out-what-one-second-buys/)

## Basic info · 基础信息

| Form field | Copy or select | 中文核对 |
|---|---|---|
| BUIDL Name / Title | ChainSentry | 项目名 |
| Vision / Tagline | Cross-chain liquidity guardrails for the next scheduled trade. | 在下一笔定投成交前检查跨链流动性风险 |
| Hackathon | Reactive Omni Buildathon | 赛事 |
| Track | Set It and Forget It | 官方第二赛道，项目主题是跨链自动化 |
| Category | DeFi | 优先选 DeFi。允许多选且有对应选项时可加 Cross-Chain、AI & Agents |
| Ecosystems / Chains | Reactive Network, Base, Unichain | 公网实证使用 Lasna、Base Sepolia、Unichain Sepolia |
| Tags / Skills | Reactive Network, Solidity, Foundry, Base, Unichain, DeFi, ERC-4626, Permit2, MCP, AI Agents, Next.js | 按页面可选标签填入。Permit2 属于本地 V3 |

## Visuals and description · 图片与正文

| Form field | Upload or paste | 中文核对 |
|---|---|---|
| BUIDL Logo | [logo-512.png](assets/logo-512.png) | 512 × 512 PNG，源自项目 SVG 图标 |
| Cover Image | [cover-1600x900.png](assets/cover-1600x900.png) | 1600 × 900 PNG，线上官网英文首屏实截 |
| BUIDL Description | [Copy the English description](https://raw.githubusercontent.com/linyiji/ChainSentry/main/docs/dorahacks/BUIDL_EN.md) | 复制整篇英文正文；发布前将文末视频占位符与视频字段一起更新。[中文对照](BUIDL_ZH.md) |

## Links · 项目链接

| Form field | Copy value |
|---|---|
| GitHub Repository / 源码 | https://github.com/linyiji/ChainSentry |
| Live Demo / Website / 官网 | https://chain-sentry-azure.vercel.app/ |
| Interactive Workbench / 交互工作台 | https://chain-sentry-azure.vercel.app/prototype |
| Archived Run 003 / 历史实证 | https://chain-sentry-azure.vercel.app/archive |
| Pitch Deck / Docs / 90 秒评委指南 | https://github.com/linyiji/ChainSentry/blob/main/JUDGE.md |
| Demo Video / 演示录像 | [TBD] |

Use the judge guide for a **documentation URL**. If a separate field requires a slide deck, supply a public deck there. 视频需短于 3 分钟，录制并上传后填写公开播放链接。[English recording script](VIDEO_SCRIPT_EN.md)

## Team & contact · 团队与联系方式

| Form field | Copy value | 中文核对 |
|---|---|---|
| Builder handle | zeno_zhuang | 公开 Builder 名称 |
| Builder profile | https://dorahacks.io/builder/zeno_zhuang | DoraHacks 个人页 |
| Contact | [YOUR_EMAIL / TELEGRAM / X] | 提交时在表单内填写希望评委使用的联系方式 |
| Additional team members | | 如有队友，填写其同意公开的 Builder 名称 |

## Hackathon questions · 附加问答

### 1. What problem does it solve? · 解决什么问题？

A pool can lose a quarter of both reserves and still show the same spot price. The next scheduled purchase then consumes a larger share of the remaining liquidity. ChainSentry lets the owner specify how much liquidity must remain before the Base vault may spend. For idle funds held in a yield vault, a separate utilization rule can request a redemption into the next installment’s cash buffer.

### 2. How does it use Reactive Network? · Reactive 具体做什么？

On Reactive Lasna, the shared Sentinel watches pool reserve events and sends a strategy-specific signal when a bound threshold is crossed. The Primary Guardian watches yield utilization and schedules eligible orders on Cron100. The Base router authenticates the callback, and the vault checks the strategy and local reserves before spending. A control event reports the resulting state back to Lasna so a confirmed pause can release the affected rule while other subscriptions remain active.

### 3. What was built and verified on testnet? · 哪些是公网结果，哪些是本地结果？

In public Run 003, a sell shock triggered a pause with 10.00 mUSDC left, and a separate unforwarded drain was caught by the Base reserve check. In public Run 004, a 22% withdrawal triggered a zero-spend hard pause with a one-second block-time difference. The other two branches proved a 100 mUSDC recall and a transient-risk clearance, but later callbacks failed, leaving full public acceptance at 1/3 and product signing locked. Run 004B passed all three scenarios locally at 750k Primary and 500k Sentinel gas, then stopped before public signing when the Lasna estimate exceeded the authorized budget. V3’s 17,738-byte vault has passed local tests and awaits public deployment.

### 4. What are the deployed contract addresses? · 三链部署地址

On Reactive Lasna (5318007), the shared Sentinel is [0xAe1E00AC039a96727682f7829B1f4087017469E7](https://lasna.reactscan.net/address/0xAe1E00AC039a96727682f7829B1f4087017469E7) and the Primary Guardian is [0xCF00b0d411EA1AAD5aDE2f99F24C8470AC14B6c5](https://lasna.reactscan.net/address/0xCF00b0d411EA1AAD5aDE2f99F24C8470AC14B6c5). On Base Sepolia (84532), the callback router is [0x71F83556b969cac3fD7092cA847dc389E2391B72](https://sepolia.basescan.org/address/0x71F83556b969cac3fD7092cA847dc389E2391B72) and the execution vault is [0xcc3A84D51125617aDA7e9683a22e29aA9c69513B](https://sepolia.basescan.org/address/0xcc3A84D51125617aDA7e9683a22e29aA9c69513B). On Unichain Sepolia (1301), the controlled Run 004 source pool is [0x68Ccf9636d3E88fe25084A62BaD47C3F6Fc1B918](https://unichain-sepolia.blockscout.com/address/0x68Ccf9636d3E88fe25084A62BaD47C3F6Fc1B918).

**Public loop · 三跳交易。** [Unichain withdrawal](https://unichain-sepolia.blockscout.com/tx/0x49dc9cc3db46db5980826dca957a492390da3eefff8bbe481f835cad5a708049) → [Lasna dispatch](https://lasna.reactscan.net/tx/0xa4e6ca563fbb95a3db6f4da4872ca34c7356166cd11d7edac6f3306573d423ce) → [Base pause](https://sepolia.basescan.org/tx/0x952a1fdc81e942de63cf20cd6cd2746c711a82a3aac484a18eaa472798f8b37a)

### 5. What’s next for V3 and REACT demand? · 下一步与 REACT 需求

The next public milestone is to complete all three Run 004B branches under an adequate service budget and reconcile the closing balances. V3 locally supports exact Permit2 funding on Base, asynchronous Lasna confirmation and separate author, funder, executor and recipient roles. It can reinvest eligible idle funds after fresh health and liquidity checks while leaving a hard risk pause under funder control. Each chain’s fee pool refuels its own payer, so more monitored activity creates demand for native service credit, including lREACT on Lasna. Converting execution or realized-yield fees into that credit remains a treasury operation.

[Run 004 benchmark](../run-004/BENCHMARK.md) · [Run 004B preflight and local results](../run-004b/BENCHMARK.md) · [Verified deployment](../../evidence/run-004/verified-deployment.json) · [V3 local verification](../v3-local.md)
