# AI看基 · 基金 ETF 实时行情

> 一个装在浏览器右上角的基金/ETF 盯盘面板：实时行情、持仓盈亏、行业看板，还能接自己的大模型问持仓。

Edge / Chrome 扩展（Manifest V3），纯前端、无后端、无账号、数据只存本地。

![AI看基 - 基金ETF实时行情](store/01-自选行情.png)

---

## 功能

| 能力 | 说明 |
|---|---|
| 实时行情 | 场内 ETF / LOF 走交易所成交行情，最短 30 秒刷新；东方财富不可达时自动切腾讯行情 |
| 场外基金 | 显示基金公司最新披露净值与当日涨跌幅，并标注净值日期 |
| 持仓盈亏 | 填一次成本价与份额，浮盈浮亏、收益率、总市值自动计算，红涨绿跌 |
| 统计看板 | 行业市值占比、行业盈亏、按市值排序的明细、集中度诊断 |
| 涨跌提醒 | 超过阈值弹系统通知，同一只 30 分钟内不重复打扰 |
| 工具栏角标 | 不打开弹窗也能看到自选平均涨跌幅 |
| AI 问基 | 接任意 OpenAI 兼容接口（自备 Key），结合你的真实持仓作答，流式输出 |
| 界面 | 深色 / 浅色 / 跟随系统，三套强调色，数字等宽对齐 |

## 截图

| 自选行情 · 深色 | 持仓盈亏 · 浅色 | 统计看板 |
|---|---|---|
| ![](store/01-自选行情.png) | ![](store/02-持仓盈亏.png) | ![](store/03-统计看板.png) |

| AI 问基 | 主题皮肤 |
|---|---|
| ![](store/04-AI问基.png) | ![](store/05-主题皮肤.png) |

## 安装

**方式零：Edge 商店（已上架）**

[→ 在 Microsoft Edge 加载项中安装 AI看基](https://microsoftedge.microsoft.com/addons/detail/eelomcphbjgpmjljklgflbfgkenklpman)

商店 ID `ORDCKGWXGJP0`，版本 v1.4.6，上架日期 2026-12-07（商店在线版本随审核更新）。

**方式一：源码加载（推荐，便于改）**

```bash
git clone https://github.com/xlqmbh/AI-ETF.git
```

1. 浏览器地址栏输入 `edge://extensions/`（Chrome 则是 `chrome://extensions/`）
2. 打开「开发人员模式」
3. 点「加载解压缩的扩展」，选择克隆下来的 `AI-ETF` 目录（选目录本身，不要选里面的单个文件）

要求内核 **121+**（`optional_host_permissions` 依赖）。

## AI 问基怎么配

1. 点顶部 **AI** 图标 → 「配置」
2. 填接口地址（OpenAI 兼容，示例 `https://router.shengsuanyun.com/api/v1`）、模型名、API Key
3. 点「授权域名」放行一次该接口域名——扩展不会预先申请任意网站权限
4. 回到对话，直接问「我的仓位集中度风险大吗」

支持本地大模型：接口填 `http://127.0.0.1:11434/v1`（Ollama）或 LM Studio 的本地端口即可。

> 请求从扩展直接发往你配置的服务商，不经过任何中间服务器；Key 只存在本地 `chrome.storage.local`。

## 数据说明

- **场内 ETF / LOF**：东方财富公开行情（`push2` / `push2delay` / `push2his`），失败回退腾讯 `qt.gtimg.cn`，是真实的成交行情。
- **场外基金**：2026 年 1 月起监管要求下线"基金实时估值"，各平台已全部下架。本项目显示的是**最新披露的单位净值**及其当日涨跌幅（通常 T 日晚上更新），面板上用「净值」标签区分。
- 行情接口对密集请求会限流甚至断连，代码里做了双源回退、指数退避与行内重试，偶发「待更新」点一下 ↻ 即可。

## 隐私

- 自选、持仓、设置、AI 配置与对话记录全部存于 `chrome.storage.local`，不上传任何服务器。
- 不注入网页、不读取页面内容、不收集浏览历史、不出售数据。
- 卸载扩展即清空全部本地数据；也可在设置里「清空自选」。

## 开发

```
manifest.json      # 扩展清单
background.js      # Service Worker：定时拉行情、算平均、更新角标、发通知
popup.html/css/js  # 弹窗界面：列表 / 看板 / AI / 设置
icons/             # 图标
使用说明.md         # 中文使用手册
store/             # 商店素材：5 张 1280×800 截图、300×300 图标、440×280 宣传图
privacy.html       # 隐私政策页（GitHub Pages 同上架商店填的地址）
```

校验打包（生成 .crx 仅用于本地检查，商店传 zip）：

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --pack-extension="$PWD" --no-message-box
```

## 免责声明

行情数据来自第三方公开接口，仅供参考，可能存在延迟或缺失；本项目**不构成任何投资建议**。

## 联系

个性化定制、功能建议、Bug 反馈：**82998276@qq.com**（也欢迎直接开 Issue）

## License

[Apache License 2.0](LICENSE)