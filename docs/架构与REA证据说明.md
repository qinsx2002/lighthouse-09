# 架构说明与 morluto/rea 证据边界

## 一、morluto/rea 逆向分析证据

本项目基于 `morluto/rea`（`rea-agents 7.0.0` + `Wakaru 1.14.0` + `Node 26.14.0`）在受限沙盒（`prlimit`）内对线上发布包进行静态结构化恢复与核对，未执行任何待分析目标代码：

- **目标站点**：`https://samsy.ninja/`
- **线上主包**：`https://samsy.ninja/assets/js/main-CUUWzHCg.js`
  - 体积：`3,903,310` 字节
  - SHA-256：`8ccbf81e0a486a2a22375b6124a4cea1eead983c71122380c2a312c544aecfa7`
- **线上样式表**：`https://samsy.ninja/assets/css/main-rb3R8F1q.css`（`48,518` 字节）
- **本次 REA 恢复证据**：
  - 工具链：`rea-agents 7.0.0`、`wakaru 1.14.0`（通过 `REA_WAKARU_COMMAND` 显式指定）
  - 操作：`recover-javascript-sources --extraction-mode structural --rewrite-level minimal`
  - Evidence ID：`ev_f9bcc127088477b34488751a86e53b663f1f1900b8b922a56bba95a02919ac2a`
  - 状态：`complete`（`total: 1, failed: 0`，耗时 `9,022 ms`）
  - 告警：`commonjs_export_unrecovered`（恢复产物包含未还原的 CommonJS 引用，不可直接执行）

## 二、REA 能力边界与源码重建原则

1. **静态分析而非运行等价导出**：REA 明确标注 `runtime_equivalence: "unknown"`，单文件打包后的 Rollup/Vite ESM bundle 经 Wakaru 恢复后仅作为架构定位、常量核对与模块关系梳理的只读证据，绝不直接拷贝为运行代码。
2. **第三方依赖完全解耦**：原线上主包内联了 Three.js、@pixiv/three-vrm、Vue 3、Vuex 4、Vue Router 4、GSAP、PartySocket、three-mesh-bvh、virtual-scroll、lil-gui 等第三方库。本项目全部改用 `package.json` 规范依赖安装，只重建干净的业务源码模块。
3. **样式去重与 SFC 重构**：线上 48.5 KB CSS 因原项目在 12 个 `<style scoped>` 中重复引入公共 Reset 而产生大量冗余规则。本项目将全局 Reset 与公共排版规则抽离至 `src/styles/base.css`，每个 Vue 组件仅保留自身独立样式，生产构建 CSS 体积精简至约 `18.1 KB`。

## 三、核心模块架构

| 分层 | 目录 | 职责说明 |
| :--- | :--- | :--- |
| 应用引导与桥接 | `src/main.js`, `src/engine/EngineBridge.js`, `src/engine/WorldApp.js` | 协调预加载遮罩、3D 引擎初始化、渲染主循环与 Vue 应用挂载 |
| 图形与 TSL 管线 | `src/engine/Renderer.js`, `src/engine/PostProcessing.js`, `src/graphics/*` | WebGPU/WebGL2 渲染器、MRT Emissive Bloom + CRT 扫描线/VHS 故障后处理、实例化节点材质与自定义 `copy()` 保护 |
| VRM 角色与烘焙 | `src/avatar/*` | Mixamo 骨骼重定向、多 Worker 骨骼动画纹理烘焙、4×4 表情图集与实例颜色着色器 |
| 3D 世界与玩法 | `src/world/*`, `src/player/*`, `src/text/*` | 实例化赛博城市、镜面反射地板、25 作品 3D 视频巨幕与 MSDF 标题、BVH 碰撞、换肤机、DJ 台、NPC 对话、速度线与表情粒子 |
| 音频与多人 | `src/audio/*`, `src/multiplayer/*`, `server/multiplayer-server.mjs` | Web Audio 音轨与音效管理、夜店低通滤波、PartySocket 多人状态同步及可选本地服务端 |
| 前端 UI 与路由 | `src/components/*`, `src/views/*`, `src/store/*`, `src/router/*`, `src/preloader/*`, `src/ui/*` | 141 帧 Canvas 预加载、五大路由与任务追踪、2D 故障解码与 CJT 逐行入场动画、桌面与移动端响应式 HUD |

## 四、已知差异与未覆盖边界

1. **Three.js 版本差异**：本项目锁定 `three@0.182.0`，采用 `PostProcessing` API 并在 `ReflectiveFloor.js` 中使用 `resolutionScale` 替代已弃用的 `resolution` 参数。
2. **本地视频源策略**：原站 `smsygen02.b-cdn.net` 对外部域名返回 HTTP 403；本项目在非 `samsy.ninja` 域名下默认加载本地 `public/videos/` 资源（已内置全部 25 个作品 `.webm` 视频、`derivative.mp4` 及 `loading.mp4`，支持 `?cdn=true` 切换回原站 CDN；Safari 若需离线播全量作品可按同名规则补充 `.mp4`）。
3. **多人服务端**：默认配置保留原站 PartyKit 主机协议；本地双窗口联调通过 `npm run server:mp` 与 `?partyHost=127.0.0.1:8787` 验证，未对原站线上 PartyKit 生产后端进行压测。
4. **硬件与真机范围**：本机自动化验收在 Linux Chrome 155 软件 WebGL2（SwiftShader）环境下完成；物理 GPU WebGPU 后端、iOS Safari 及 Android 真机尚未实测。
