# antumi-plugin-jupyter

在 Antumi 里运行 Jupyter Lab 的独立插件。安装并启用后，左侧主导航会多一个 **Jupyter** 入口：

- 启动 / 停止当前后端机器上的 Jupyter Lab（本机或 SSH 服务器）。
- 默认工作目录是后端用户的 Home 目录。
- Jupyter Lab 在内置浏览器面板打开；关闭面板不会停止服务器。
- 启动命令可配置，默认 `jupyter lab`，可以填绝对路径或 `conda run` / `uv run` 命令。

## 要求

- Antumi `>=0.21.8 <1.0.0`（需要插件页面能力）。
- 运行 Antumi core 的机器上已安装 JupyterLab（本机或远程服务器）。
- 构建需要 Node `>=22.13`。

## 构建

```sh
npm ci
npm run check
```

`npm run check` 依次执行类型检查、单元/集成测试、构建和协议 smoke 测试。产物：

```text
dist/
  plugin/                         # 本地目录安装选这个
    manifest.json
    main.mjs
    page/
  antumi-plugin-jupyter-0.1.0.zip # 或 ZIP 安装
```

SDK 没有发布到 npm，仓库里提交了从 Antumi 主仓库打出的
`vendor/antumi-plugin-sdk-0.8.0.tgz`。需要重新打包时，在 Antumi 主仓库执行：

```sh
pnpm --dir packages/plugin-sdk pack --out /path/to/antumi-plugin-jupyter/vendor/antumi-plugin-sdk-0.8.0.tgz
```

## 安装

### 本机

Antumi → 设置 → 插件 → 从其他位置安装 → 本地目录或 ZIP，选择 `dist/plugin/` 或 ZIP，勾选信任后安装。

### 远程 SSH 服务器

插件必须在 **core 所在的服务器** 上运行，Jupyter 也必须装在那台服务器上。

- 推荐发布 GitHub Release，把 ZIP 作为附件；在 Antumi 里用 GitHub 项目地址安装，core 会在服务器上下载。
- 也可以把 ZIP 放到服务器上，在安装界面的「本地目录或 ZIP」里手动填写服务器上的路径。桌面端的「选择目录 / 选择 ZIP」按钮选的是本机路径，远程时不要用它们。

## 使用

1. 左侧栏点 **Jupyter**，打开插件页面。
2. 第一次先在「启动命令」里确认命令。你的 Jupyter 不在登录 shell 的 PATH 里时，填完整路径，例如：

   ```text
   /Users/you/micromamba/envs/jupyter/bin/jupyter lab
   conda run -n jupyter jupyter lab
   uv run --with jupyterlab jupyter lab
   ```

3. 点「启动 Jupyter Lab」。服务器启动成功后，插件会自动在内置浏览器面板打开 Jupyter Lab；页面保留启动、停止、日志和命令设置。
4. 关闭浏览器标签或插件页面不会停止 Jupyter。回到左侧栏的 Jupyter 页面可以重新打开、停止或修改命令。
5. 「返回会话」回到聊天；Jupyter 标签继续留在浏览器面板。

JupyterLab 自己会恢复上次的工作区和目录，所以关闭再打开通常能看到上次的 notebook 和目录。手动停止服务器后再启动，服务器根目录重新从 Home 开始。

## 状态和清理

插件自己的数据在（后端机器上）：

```text
~/.antumi-plugin-jupyter/
  config.json
  state.json
  jupyter.log
```

- `jupyter.log` 用于排查启动错误；插件页面只显示去除 token 后的日志尾部。
- Jupyter 只监听 `127.0.0.1`，使用随机端口和随机 token。
- 禁用或卸载插件不会自动杀掉已经运行的 Jupyter。卸载前先在插件页面点「停止」，或手动结束进程并删除 `~/.antumi-plugin-jupyter/`。

## 限制

- 入口在左侧栏；Antumi 的插件 API 目前不能往底部栏加按钮。
- Jupyter Lab 在内置浏览器面板显示，不是独立的右侧停靠面板。
- 不弹目录选择，服务器根目录固定为后端 Home；需要别的目录时可以在 JupyterLab 里切换。
- 每次点「打开 Jupyter Lab」会新建一个浏览器标签；插件 API 不能查询或聚焦已有标签。启动成功后只自动打开一次。
- Windows 上 detached 进程的清理是尽力而为；优先支持 macOS/Linux 和远程 Linux 服务器。
- 插件页面是沙箱 iframe，不能联网；所有操作都经过插件后台在服务器上完成。

## 开发

```text
src/
  main.ts              # runPlugin 入口
  page-handlers.ts     # 页面可调用的方法
  jupyter-service.ts   # 启动、探活、停止
  command.ts           # 命令拼装、shell/env、端口、URL 解析
  state.ts             # state/config、锁、日志脱敏
page/
  index.html
  main.ts              # 插件页面 UI（打包成 IIFE）
  main.css
test/fake-jupyter.mjs  # 集成测试用的假 Jupyter
scripts/build.mjs
scripts/smoke.mjs
```

`src/jupyter-service.test.ts` 会真正 detached 启动 `test/fake-jupyter.mjs`，轮询到 running 后再停掉，用来验证跨进程的状态、URL 解析和进程组清理。
