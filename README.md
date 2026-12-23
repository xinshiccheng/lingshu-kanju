# 看剧AI 灵枢插件

灵枢（Lingshu）iOS 插件，目标站点：<https://kanju.ai/>（看剧AI）。

## 功能

- **发现页**：读取站点首页 feed，按「大家都在看 / 本周追剧 / 各类型」分区展示。
- **目录页**：电影、剧集、短剧、动漫、综艺、纪录片，支持排序与热播榜、高分电影、韩剧在追。
- **搜索**：按片名搜索，可用 `kind=` 过滤类型。
- **详情**：简介、类型 / 地区 / 年份 / 主演 / 导演可点标签、完整剧集、其他季与版本推荐。
- **播放**：按剧集 token 拉取线路，优先选直连 m3u8（过滤网盘与腾讯 / 爱奇艺 / 优酷 / 芒果外链）。

## 安装

灵枢 App → 插件 → 添加仓库，粘贴：

```
https://raw.githubusercontent.com/xinshicheng/lingshu-kanju/main/manifest.json
```

## 实现说明

- 站点是 React SPA，数据全部走同源 `/v1` JSON 接口。
- 每个 `/v1` 请求都要求 HMAC-SHA256 签名：报文为 `METHOD\npath+query\ntimestamp\nnonce`，密钥取自站点前端 bundle，请求头带 `X-AI-Movie-Site-Host`、`x-ai-movie-timestamp`、`x-ai-movie-nonce`、`x-ai-movie-signature`。插件用 `$lib.CryptoJS.HmacSHA256` 计算，无需原生 crypto。
- 首页被分配到 `kanjuNN.com` 这类专属域名时，`https://kanju.ai` 本身仍可直接响应签名接口，因此插件固定用主域名。

## 已知限制

- 站点线路多来自第三方采集源，个别线路可能失效；插件会按 `preference_weight` 选最优直连 m3u8。
- 若站点更换签名密钥或接口协议，插件需要同步更新。
- 未实现离线 fixture；本地验证请直接联网运行。

## 本地验证

```bash
npm i -g lingshu-runtime
lingshu test kanju --dir .
lingshu manifest --dir . --check
lingshu run kanju list
lingshu run kanju search "庆余年"
lingshu run kanju explore
```
