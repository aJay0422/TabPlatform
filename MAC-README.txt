TabPlatform  ·  MacBook 快捷迁移

适用 Apple Silicon（M 系列）Mac。请使用桌面 Chrome 等现代浏览器。

1. 将 ZIP 完整拷到 Mac 本地磁盘。解压到新目录，已有曲库请保留，切勿覆盖。
2. 双击 TabPlatform 内的 start.command。程序会在本机 http://127.0.0.1:5174/ 打开曲库。运行期间请保持终端窗口打开。按 Control + C 停止。
3. 如解压工具未保留可执行权限，可在该目录的终端执行 sh start.command。若 macOS 阻止应用运行，请使用已安装并受信任的 Node.js 24 执行 node launch.mjs。无需安装 npm 依赖。
4. 若本机已有正在使用的 TabPlatform，先关闭旧服务。需要合并两个曲库时请用原平台「导出全库」和目标平台「导入资料包」。
5. 首次迁移后，可用「备份与迁移」的日期变更包继续迁移。不同修订保留双方，不自动双向同步。

解压后的 library-data 是新曲库，编辑与练习记录保存在此。压缩包含个人资料、谱图、音视频和已有录音，请妥善保管。
只包含打包时已入库的素材。iCloud 未下载的缺页、分轨模型、任务队列、回收区、旧库每日快照、浏览器显示偏好不包含在内。
已有分轨可直接使用。新分轨需要额外配置推理环境。网站视频需要联网。

第三方组件
Node.js 24.14.0 darwin-arm64 许可见 dist/mac-runtime/LICENSE
alphaTab 1.9.0（MPL 2.0）源码 https://github.com/CoderLine/alphaTab ，许可见 node_modules/@coderline/alphatab/LICENSE
Bravura 字体与 Sonivox 音源许可分别在 alphaTab 的 dist/font 和 dist/soundfont 目录
PDF.js 6.5.438 许可见 node_modules/pdfjs-dist/LICENSE
