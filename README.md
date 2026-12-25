# EARTH ONLINE · 地球人生模拟器

手机优先的中文私人生活模拟游戏。保留财富、人生模块、任务、成就、地图、时间胶囊和年度报告；角色页升级为透明 PNG 分层纸娃娃衣帽间，并加入六个可切换的像素生活场景。

## 架构检查报告

升级前，玩家档案和所有历史记录放在一个 `localStorage` JSON 项中。它没有数据版本迁移、完整恢复或跨设备同步；浏览器清理站点数据就会丢失档案。Service Worker 已存在，但只缓存旧版网页资源。

本次升级把本机持久化改为 IndexedDB，新增按版本升级、旧档迁移、删除墓碑、JSON 备份/恢复和 24 个月滚动本机检查点。云同步可选使用 Supabase Auth、带行级安全的数据库和私有照片存储。任务周期使用本地真实日历日期；应用关闭期间不会漏掉周期切换，重新打开或回到前台时会自动结算。

## 像素角色与衣帽间

- `wardrobe-data.js` 定义角色素材、分类、条件解锁与场景目录；素材生成脚本为 `tools/generate_pixel_assets.py`。
- `assets/pixel/` 包含统一 96×144 画布的透明 RGBA 角色图层：身体与肤色、5 款发型（后发与刘海分层）、内搭、5 件上衣、5 件下装、2 件连衣裙、3 件外套、5 双鞋、10 件饰品、包包及手持物；另有卧室、衣帽间、办公室、街道、咖啡厅和公园 6 张像素场景。
- 角色造型、收藏、保存的穿搭方案和当前场景写入 IndexedDB 的玩家档案，因此随完整 JSON 备份和 Supabase 档案同步保存。解锁根据存款、旅行、事业及健康历史动态计算。
- 补充/修改像素素材时，可在项目目录运行 `python3 tools/generate_pixel_assets.py`。角色和场景图片需以最近邻方式缩放，保留透明通道和图层锚点。

## 本地运行

在项目目录运行：

```bash
python3 -m http.server 8000
```

浏览器访问 `http://localhost:8000`。localhost 和 HTTPS 支持 IndexedDB 与 Service Worker；`file://` 双击模式不能可靠启用安装和离线缓存。

## 数据结构与迁移

- IndexedDB 数据库：`earth-online-db`，当前结构版本为 4。
- `meta` 保存玩家档案、日历结算游标、设置和 Supabase 登录会话；`entries` 保存每条人生记录；`goals` 保存长期目标；`questStates` 保存每日/每周/每月任务状态；`tombstones` 保存删除同步标记；`backups` 保存本机月度检查点。
- 首次打开时自动从 `earth-online-life-v2` 或旧版 `earth-online-v1` 迁入。迁移只复制，不清除旧 LocalStorage 副本。
- 数据库升级使用 IndexedDB `onupgradeneeded` 与递增 schema version；未来结构变更应递增 `DB_VERSION`，只补充字段/索引或显式搬迁，不重建并清空用户数据库。
- 每月本机检查点保留最近 24 个月，包含删除标记但不含照片。完整 JSON 导出包含记录、照片、外观、任务、目标和删除标记；认证令牌不会进入导出文件。
- 日期按设备当前本地时区处理。日任务键为 `YYYY-MM-DD`，周任务从周一开始，月任务键为 `YYYY-MM`。旧周期状态留在档案里，新的周期自然显示为未完成。

## JSON 备份与恢复

进入「档案 / 人生时间胶囊」：

1. 点「导出完整 JSON」下载可离线保存的完整备份。
2. 用「导入 JSON」选择合并或替换。合并按记录更新时间选择版本；替换前页面会要求确认。
3. 「恢复本机月备份」恢复最近的本地检查点。该检查点不含照片；照片请从完整 JSON 恢复。
4. 云端备份在每次成功同步时更新当月快照；设备跨月后首次同步会创建新月份快照。

建议把完整 JSON 定期保存到设备以外的安全位置。浏览器站点数据被清除后，本地 IndexedDB 和本机检查点也会一起删除。

## Supabase 手机/电脑同步

项目没有内置任何云端账号或密钥。要启用同步，请使用自己的 Supabase 项目：

1. 创建 Supabase 项目，在 SQL Editor 中**仅运行一次** [`supabase/migrations/202612030001_initial.sql`](supabase/migrations/202612030001_initial.sql)。它创建玩家档案、人生记录、目标、任务、月度备份表和私有 `life-photos` bucket，并配置 `auth.uid()` 行级权限及 Storage 用户目录策略。
2. 在 Supabase Auth 启用 Email 登录，并设置站点 URL / 重定向白名单，包含实际部署的 HTTPS 域名。
3. 在网页设置中填入 Project URL 和 publishable key（旧项目可用 anon key），创建账号或登录后同步。网页会拒绝 `service_role` / secret key；这类密钥能绕过行级权限，绝不能放进浏览器。
4. 在另一台设备打开同一部署地址，登录同一账号并同步。冲突按更新时间合并；删除标记也会同步。每台设备首次成功同步后会绑定此云端账号，避免同一浏览器把本机档案误传给另一账号。

云数据库和照片 bucket 都按用户隔离。备份与同步只在登录并联网时进行；离线时继续使用 IndexedDB，恢复联网后自动同步。修改数据库策略或表结构后，需同时维护 migration SQL。

## PWA 与部署

将项目内网页文件和 `supabase/` 目录部署到 HTTPS 静态托管服务（如 GitHub Pages、Netlify 或 Cloudflare Pages）。浏览器离线缓存包含 HTML、样式、脚本、图标、manifest 和完整像素素材库，不依赖在线字体；Supabase 云端能力仍需联网。更新离线资源时递增 `sw.js` 中的缓存版本。

iPhone 用 Safari 分享菜单选择「添加到主屏幕」；Android 浏览器可使用「安装应用」或「添加到主屏幕」。`manifest.webmanifest` 提供 standalone 显示模式、192/512 PNG 和 SVG 图标。

## 验证

启动本地 HTTP 服务后，打开 `http://localhost:8000/tests/architecture.html?earth-test=run1`（每次使用新的编号）。验证页使用独立的 `earth-online-db-test-run1`，覆盖旧版本数据库升级、LocalStorage 迁移、跨年度记录/照片存储、纸娃娃外观/收藏/穿搭持久化、JSON 和检查点恢复、删除标记、云合并规则、密钥保护、日/周/月结算和像素素材离线缓存。它不会访问正式 `earth-online-db`。

连接真实 Supabase 项目后，还需在两台已登录设备分别执行一次同步，确认项目 Auth、RLS 策略和网络可用。当前工作区没有 Supabase 项目 URL 或 publishable key，因此真实云端登录和双设备往返无法在这里代跑。
