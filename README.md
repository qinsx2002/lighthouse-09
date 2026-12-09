# SMSY-Gen02 源码复刻项目（Antigravity）

基于 **morluto/rea**（Reverse Engineer Anything，`rea-agents 7.0.0` + `Wakaru 1.14.0` + `Node 26.14.0`）对 `https://samsy.ninja/` 进行静态逆向分析、架构拆解与模块化源码重建的独立前端工程，而非简单抓站或压缩包本地化。

## 技术栈

- **框架层**：Vue 3.5 + Vuex 4 + Vue Router 4 + Vite 6
- **3D 渲染与着色器**：Three.js 0.182（`three/webgpu` 与 `three/tsl` 节点着色器管线，支持 WebGPU 与自动回退 WebGL2）
- **角色与骨骼动画**：`@pixiv/three-vrm` 3.4 + Web Worker 离线骨骼矩阵纹理烘焙 + Instanced GPU 蒙皮材质
- **物理与交互**：`three-mesh-bvh` 胶囊体碰撞、`virtual-scroll`、`gsap`、`lil-gui`（仅调试/编辑器模式按需懒加载）
- **多人同步**：`partysocket` + 兼容原站 PartyKit 协议的零依赖本地多人服务（`server/multiplayer-server.mjs`）

## 目录结构

```text
samsy-ninja-antigravity/
├── index.html                  # 应用 HTML 入口
├── vite.config.js              # Vite 构建与 ES Worker 配置
├── package.json                # 依赖与运行脚本
├── server/
│   └── multiplayer-server.mjs  # 可选本地多人 WebSocket 同步服务（零外部依赖）
├── public/                     # 静态资源（GLB 城市、VRM 模型、BMFont、音频、视频、图集）
├── docs/
│   └── 架构与REA证据说明.md     # REA 证据链、能力边界与模块架构映射
└── src/
    ├── main.js                 # 应用总引导（Preloader -> 3D 引擎 -> Vue 挂载）
    ├── App.vue                 # 根组件、路由状态同步与全局 HUD 编排
    ├── config/                 # 常量、运行环境标志、事件总线、应用状态机
    ├── data/                   # 城市布局、作品数据、任务系统、音轨、VRM 动画与预加载图集
    ├── engine/                 # Renderer、PostProcessing、Camera、Collision、Mediator、WorldApp、EngineBridge
    ├── graphics/               # InstancedGeometry、InstancedNodeMaterial、PipelineMesh、TSL 节点插件
    ├── avatar/                 # VRM 骨骼重定向、WorkerPool、WebWorkerBaker、GPU 蒙皮材质
    ├── text/                   # BMFont 排版与 3D MSDF 文本渲染、3D 故障解码动画
    ├── world/                  # CyberCity、ReflectiveFloor、WorksVideoScreen、WorksText3D、NPC/DJ/换肤机/教程/粒子/速度线
    ├── player/                 # 第三人称角色、BVH 碰撞控制、移动端虚拟摇杆
    ├── audio/                  # Web Audio API 引擎、夜店低通滤波与静音/切歌控制
    ├── multiplayer/            # PartySocket 多人状态同步与插值渲染
    ├── preloader/              # 141 帧 TexturePacker Canvas 预加载器
    ├── ui/                     # 2D 字符故障动画、逐行拆分与上滑入场动画器
    ├── styles/                 # 全局基础样式与排版规则
    ├── store/                  # Vuex 4 状态管理
    ├── router/                 # Vue Router 4 五大路由与任务追踪守卫
    ├── components/             # 顶部菜单、左上角标识、按键教程、全局性能/音频 HUD、通知队列、作品详情弹层
    ├── views/                  # HomeView、WorksView、AboutView、TutorialView
    └── extras/                 # 低功耗探测、Konami 彩蛋、SceneEditor、GameBoyController
```

## 快速启动

```bash
# 安装依赖
npm install

# 启动本地开发服务（默认端口 5173）
npm run dev

# 生产构建
npm run build

# 预览生产构建产物
npm run preview
```

### 可选本地多人同步测试

```bash
# 终端 1：启动本地多人 WebSocket 同步服务（默认 ws://127.0.0.1:8787）
npm run server:mp

# 终端 2：启动前端预览后，打开两个浏览器窗口访问：
# http://localhost:4173/?partyHost=127.0.0.1:8787
```

### 可选 URL 调试参数

- `?cdn=true` / `?cdn=false`：显式切换是否使用原站 CDN 视频源（非 `samsy.ninja` 域名默认使用本地 `/videos/*.mp4`）
- `?partyHost=127.0.0.1:8787`：覆盖多人 WebSocket 主机地址
- `?debug=true`：开启调试面板（`lil-gui`）并重置本地任务缓存
- `?editor=true`：进入内置 3D 场景布局编辑器模式
- `?gameboy=true`：启用本地 GameBoy 串口/WebSocket 控制器
