# 📁 传得上 · UploadFit

**[打开在线整理台 ↗](https://wu-make.github.io/upload-fit/)**　·　[点选抠图](https://wu-make.github.io/upload-fit/#t=%7B%22v%22%3A1%2C%22title%22%3A%22%E7%82%B9%E9%80%89%E4%B8%BB%E4%BD%93%22%2C%22slots%22%3A%5B%7B%22name%22%3A%22%E6%8A%A0%E5%9B%BE%22%2C%22format%22%3A%22png%22%2C%22mb%22%3A5%2C%22background%22%3A%22select%22%7D%5D%7D)　·　[试用报名材料模板](https://wu-make.github.io/upload-fit/#t=%7B%22v%22%3A1%2C%22title%22%3A%22%E6%8A%A5%E5%90%8D%E6%9D%90%E6%96%99%22%2C%22slots%22%3A%5B%7B%22name%22%3A%22%E7%94%B3%E8%AF%B7%E8%A1%A8%22%2C%22format%22%3A%22pdf%22%2C%22mb%22%3A2%7D%2C%7B%22name%22%3A%22%E6%8A%A5%E5%90%8D%E7%85%A7%22%2C%22format%22%3A%22jpg%22%2C%22mb%22%3A0.2%7D%5D%7D)　·　[手机界面](docs/mobile.png)

报名系统只收一份 2 MB 以内的 PDF，手机里却是几张照片。把照片放进「传得上」，排好页序，填上限额，就能下载合并后的文件。结果旁边会列出实际字节数，点 **预览** 可以放大检查小字和印章。

例如，通知里写着“申请表交一份 PDF，报名照交 JPG，照片小于 200 KB”。打开上面的报名模板，把申请表正反面放进第一项，照片放进第二项，点 **整理并检查文件**。两份材料各有一个下载按钮，交到不同的上传框也方便。

**English** · Use UploadFit on your phone or desktop to remove a photo background and save a transparent PNG, merge photos and PDFs, compress an attachment to a size limit, or batch rename documents. A shared checklist opens with the same requirements and empty file pickers. Your files are processed on your device.

![传得上桌面界面：左侧排列文件，右侧设定命名和模板，底部可预览、下载或打包](docs/desktop.png)

## 四种输出方式

| 我想做什么 | 选择 | 得到什么 |
| --- | --- | --- |
| 把几张照片和已有 PDF 装进同一份申请材料 | 合成一份 PDF | 每张照片占一页，已有 PDF 按原页序插入。用「上移」「下移」调整文件顺序。 |
| 把一批照片分别压到 200 KB 以内 | 每张输出 JPG，上限填 `0.20` MB | 每张照片单独编码为 JPG。先调整质量，必要时缩小尺寸，透明区域铺白底。 |
| 给人像、商品照或纯色底图去背景 | 去背景 · 透明 PNG | 每张生成一份带透明通道的 PNG，可单独预览、下载或一起打包。 |
| 按统一规则批量重命名文件 | 仅批量命名，保留原格式 | 保留文件字节和原扩展名，检查每份是否超限。适用于已符合要求的照片和 PDF。 |

每个材料项有独立的名称、格式和大小上限，同一张清单可以同时准备申请表、证明照片和附件。前缀填「李明」、材料项取名「证明」时，两张 JPG 会命名为 `李明_证明.jpg` 和 `李明_证明_02.jpg`。文件名中的路径符号会替换为下划线。成品可逐份预览、下载，也可一次下载 ZIP。大小限制作用于 ZIP 里的每份成品。

## 点一下，留下合照里想要的人

[打开智能点选](https://wu-make.github.io/upload-fit/#t=%7B%22v%22%3A1%2C%22title%22%3A%22%E7%82%B9%E9%80%89%E4%B8%BB%E4%BD%93%22%2C%22slots%22%3A%5B%7B%22name%22%3A%22%E6%8A%A0%E5%9B%BE%22%2C%22format%22%3A%22png%22%2C%22mb%22%3A5%2C%22background%22%3A%22select%22%7D%5D%7D)，选一张照片。也可以从整理台选「去背景 · 透明 PNG」→「智能点选 / 可多选」。电脑用鼠标，手机用手指。

1. 在衣服、躯干或物体内部点一下，避开轮廓。要一起保留两个人，就分别点他们。选中的部分保持明亮，背景变暗。
2. 选多了就切到「排除」，点不想留下的部分。也可以点标记移除，或用「撤销」退回上一步。每张图最多标记 32 个点。
3. 点「看透明底」检查结果。点中外套却想保留整个人，可用「换个范围」切换最后一个保留点的候选区域。头发毛边试「人像发丝」，车架、宠物或商品只选中一小块时试「完整物体」。相互遮挡的人优先用「智能定位」。
4. 点「确认选择」后，回到清单点「整理并检查文件」。一次选入多张图片时，逐张点文件名旁的「点选主体」。下载前还可以用「修整边缘」刷回误删区域，或擦掉残留。

点选使用 [SlimSAM](https://huggingface.co/Xenova/slimsam-77-uniform/tree/5850ab45f587c112167512ffef949107115e26a0) 和人脸检测，初次约需 11 MB 模型及 3.7 MB 运行库。进入点选模式时，浏览器会趁你选照片的时间准备模型。开启省流量模式且浏览器能识别该设置时，等选好文件再加载。正式站通过 jsDelivr 读取仓库中固定版本的模型和运行库，连接失败时可切回本站，每块都校验 SHA-256。

支持共享内存的浏览器最多用 4 个线程分析照片。首次访问正式站时，页面可能在你开始操作前自动刷新一次，以开启多线程。已开始填写或选择文件时不会刷新。不支持的浏览器仍可单线程处理。同一窗口内只分析一次原图，后续点击复用图像特征。确认后清除本次分析的图像特征，模型会话最多空闲保留 90 秒，方便继续选下一张。人像发丝和完整物体会按需加载对应模型。选择坐标和照片留在本机，分享链接只记录处理规则。反光、遮挡或颜色相近的相邻主体可能需要补点和修整。

<details>
<summary>加速后，头发、合照和复杂背景有变化吗？</summary>

仍用原来的 1024 × 1024 输入和模型权重。以下是与 [单线程版本](https://github.com/wu-make/upload-fit/tree/c39321f) 的本地对照，同一浏览器、同一张照片、相同点位和导出设置。

- 10 张个人照片分别用桌面 Chrome 和触屏 WebKit 模拟测试。两端各自对比，更新前后 10 张 PNG 都逐字节一致。未公开个人样片。
- 街景合照、两人遮挡、双猫和狐猴样本在桌面端导出的 PNG 一致。两张合照分别检查只留一人和再加一人。
- PPM-100 的一张人像切到「人像发丝」，按透明度 128 划分前景，与标注的交并比（IoU）前后均为 95.98%。这是单张照片的测量值。
- 自行车切到「完整物体」，2,795,520 个像素中有 749 个透明度值发生变化，按同一阈值划分的前景完全一致。

文件一致只说明提速没有改变这些样本的结果。拍摄角度、遮挡和落点仍会影响选区。手机模拟在电脑上运行，耗时不能代表真机。
</details>

**Point-and-click background removal** · Tap to select multiple people, pets or objects. Add negative points to exclude unwanted areas, check the transparent preview and save the result as a PNG or a ZIP of multiple cutouts.

## 给照片去背景

[打开图片去背景模板](https://wu-make.github.io/upload-fit/#t=%7B%22v%22%3A1%2C%22title%22%3A%22%E5%9B%BE%E7%89%87%E5%8E%BB%E8%83%8C%E6%99%AF%22%2C%22slots%22%3A%5B%7B%22name%22%3A%22%E9%80%8F%E6%98%8E%E5%9B%BE%E7%89%87%22%2C%22format%22%3A%22png%22%2C%22mb%22%3A2%2C%22background%22%3A%22smart%22%7D%5D%7D)，选择自己的 JPG、PNG 或 WebP。白纸上的图或纯色底图可选「纯色背景 / 图表」，通常最快。证件照可选「人像」，商品照可选「物体」。整理完成后，点「预览」检查头发、细杆和主体边缘，再下载透明 PNG。需要放进 PDF 时，可以将导出的 PNG 加入 PDF 材料项，透明处会铺白底。

**拍的是合照，或者两只宠物分开坐？** 自动判断优先保留一个主体。选「合照 / 保留多人」可以保留模型识别到的多个人，选「多个物体 / 多只宠物」可以保留分开的物体。自行车辐条、花茎等细线可以试「物体细节」，也要检查旁边的枝条或栏杆有没有一起留下。

**误删了手指、头发或衣角？** 在结果旁点「修整边缘」，切换深色底、白底或棋盘格检查轮廓。用「恢复」刷回原图，用「擦除」去掉残留。放大后可在「看原图」时滑动定位，再点「回到结果」继续修。支持撤销和重做。点「保存到下载结果」后，单张 PNG 和重新打包的 ZIP 都会采用修改后的图片。预览底色只在屏幕上显示。

抠图在本机的后台线程中运行。在现代浏览器中，第一次选「物体」要下载约 **23.8 MB** 的模型分块，运行库另约 **3.7 MB**。物体模型沿用 IS-Net 的 1024 × 1024 输入，将卷积权重压缩为每层 64 个代表值。曾经的 FP16 版需要传输约 76–88 MB。人像仍使用 MODNet，首次权重约 11–13 MB。普通 PDF 整理和纯色去底无需下载识别模型。

正式站从本站和项目的 GitHub 仓库读取物体模型，人像还可以从 Hugging Face 读取。其他域名上的自托管部署从自己的站点读取模型。每块都在设备上校验，连接中断时续传剩余分块。照片留在浏览器里。[八张照片的画质对比与冷启动测试](docs/cutout-quality.md)

连续使用同一种自动抠图模式可以复用已加载的模型，空闲 90 秒后释放内存。抠图最长边为 2048 像素，文件仍超限时会继续缩小。复杂背景可能需要换另一种模式。处理或打包期间可取消，原文件可继续使用。[模型来源与授权](https://wu-make.github.io/upload-fit/cutout/third-party.html)

## 🔗 把提交要求发给别人

1. 给清单命名，添加材料项，为每项选好输出格式和文件大小上限。
2. 点 **生成分享链接**，把链接放进报名通知或工作群。对方打开后看到同一份空清单，可以直接选择自己的文件。浏览器限制自动复制时，可手动复制链接。
3. 常用清单点 **保存到本机**，下次从下拉框载入。同名保存会更新模板，此浏览器最多保留最近保存的 40 份。

分享链接在网址的 `#t=` 后面携带规则。能看到链接的人也能读到清单及材料项名称。文件内容、原文件名、本次填写的姓名前缀均留在设备上。无需账号、上传服务或 API Key。刷新会清空已选文件和下载结果。

<details><summary>📱 查看手机界面</summary>

<img src="docs/mobile.png" width="340" alt="手机上纵向排列的材料清单、整理按钮和下载结果">

</details>

## 大小、清晰度与 PDF

逐份下载直接使用已整理的文件。选择「下载全部 ZIP」后，后台线程按 1 MiB 分块读取文件；同一批结果再次下载时会复用已生成的 ZIP。更改文件或上限后会清除旧结果。

- 上限支持 **0.01–100 MB**，1 MB 按 1,000,000 字节计算。每份成品生成后按实际字节复核，须严格小于上限才会出现在下载列表中。修改规则或文件后需重新整理。
- 单份 PDF 已符合大小要求时直接保留原文件。合并普通 PDF 时优先复制原页；超限时可勾选转为图片页后重试。转图片会失去可复制文本、可交互表单、链接与数字签名，已签署文件宜用「仅批量命名」。
- 图片支持 JPG、PNG、WebP。iPhone 的 HEIC 照片请先导出为 JPEG。照片合成 PDF 时按像素比例排版，最长边最多 4096 像素。要求很小时可能看不清小字，可预览后提高限额。无法满足目标会显示出错的材料项。
- 一份清单支持 1–12 个材料项。每项最多 40 个输入文件，合成的 PDF 最多 40 页。单文件最多 40 MB，单张照片最多 2400 万像素，每次整理的输入文件合计最多 120 MB。加密 PDF 请先准备可读取的副本。
- 大小检查覆盖所填规则。用人单位或报名系统对证件内容、清晰度和专用审核工具的要求，以对应通知为准。

## 在本地运行

使用 Node.js 24，在项目根目录执行：

```sh
npm ci
npm run dev
```

打开终端显示的地址。要用电脑给同一 Wi-Fi 下的手机预览，可运行 `npm run dev -- --host 0.0.0.0`，在手机上打开终端显示的局域网地址。

## 部署到 GitHub Pages

将此目录作为仓库根目录，默认分支使用 `main`。在仓库 **Settings → Pages → Build and deployment → Source** 中选择 **GitHub Actions**。推送到 `main` 或手动运行 **Deploy UploadFit to Pages** 工作流后，部署记录会给出站点地址。

`npm run build` 生成完整静态站点 `dist/`。页面、PDF 渲染 worker、字符映射与解码资源均随站点发布，支持 `/<仓库名>/` 项目子路径。也可将整个 `dist/` 交给其他静态服务器。[Pages 工作流](.github/workflows/pages.yml)

## 测试与来源

```sh
npm test
npm run build
npm run test:browser
```

单独测抠图速度时，准备一张人像和一张物体照片，运行下面的命令。脚本用全新浏览器分别打开正式站，在同一标签页连续处理两次，记录处理和下载耗时。结果目录包含 PNG 和每个阶段的计时。手机一组使用 WebKit 触屏视口模拟。

```sh
node scripts/benchmark-cutout.mjs https://wu-make.github.io/upload-fit/ test-results/cutout portrait.jpg object.jpg
```

浏览器测试从生产构建的项目子路径导入样本，读取实际下载的 PDF、JPG 和 ZIP，检查文件名、页数、大小、模板链接和错误恢复。测试配置见 [playwright.config.js](playwright.config.js)。本机测试使用 Chrome、Windows 上的 Edge 以及 Playwright WebKit，可通过 `npx playwright install chrome webkit` 准备浏览器，Windows 还需安装 Edge。

图片导出复用 **FigClear** 的目标大小编码算法，代码位于 [src/figclear](src/figclear/)。PDF 写入使用 [pdf-lib](https://github.com/Hopding/pdf-lib)，PDF 渲染使用 [PDF.js](https://github.com/mozilla/pdf.js)，ZIP 使用 [fflate](https://github.com/101arrowz/fflate)。

如需独立验算，运行完整浏览器测试后，用装有 Pillow 的 Python 和 Poppler 命令行工具执行 `python tests/check_exports.py`。它会渲染三组浏览器导出的 PDF，核对调序后的页面颜色、合并后的文本和扫描件的实际字节数。移动端覆盖 Edge 和 WebKit 的触屏视口模拟。

遇到难处理的材料，可以在 [Issues](https://github.com/wu-make/upload-fit/issues) 里写下原格式、文件大小和目标上限，附一份能复现问题的虚构样本即可。想留着下次收材料时用，可以把在线页加入书签，或给仓库点个 ⭐。
