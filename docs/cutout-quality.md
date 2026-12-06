# 物体抠图的模型对比

同一张图选「物体」时，UploadFit 会保留置信度最高的主要连通区域。这次用 5 张人像、1 张狐猴和 2 张复杂背景照片比较轻量 IS-Net、旧版 IS-Net FP16 和 U²-NetP。人像专用模式继续使用 MODNet。

## 有参考蒙版的六张照片

表中为预测主体与参考主体的交并比（IoU），以 Alpha 0.5 为分界，越高越好。U²-NetP 使用官方 ONNX、320 × 320 输入及对应的归一化。两个 IS-Net 均使用 1024 × 1024 输入。旧版和轻量版读取 Chrome 实际导出的透明 PNG；U²-NetP 用 ONNX Runtime CPU 推理，接入同一套主体选择与边缘后处理。[PPM 人像数据](https://github.com/ZHKKKe/PPM) · [PyMatting 狐猴与参考 Alpha](https://github.com/pymatting/pymatting/tree/master/data/lemur) · [U²-NetP 权重](https://github.com/danielgatis/rembg)

| 样本 | 旧版 IS-Net | U²-NetP | 轻量 IS-Net |
| --- | ---: | ---: | ---: |
| 窗前长发 | 96.17% | 96.09% | 96.37% |
| 手持奖牌 | 96.93% | 97.77% | 97.05% |
| 黑衣与草地 | 97.62% | 88.68% | 98.11% |
| 街边和服 | 98.41% | 96.82% | 97.88% |
| 跳跃人像 | 97.05% | 95.46% | 97.25% |
| 狐猴毛发 | 95.28% | 98.04% | 95.07% |
| 逐图平均 | 96.91% | 95.48% | 96.95% |

沿参考轮廓取 11 × 11 像素形态学边缘带，比较连续 Alpha 的平均绝对误差，越低越好。旧版为 0.147，U²-NetP 为 0.213，轻量 IS-Net 为 0.144。在黑衣人像上，U²-NetP 保留了两臂与身体之间的部分草地。

沙发双猫和林间自行车没有使用人工参考蒙版。轻量版相对旧版的主体 IoU 分别为 99.59% 和 99.03%。棋盘底放大检查中，两个 IS-Net 版本都漏掉了自行车的部分细辐条，狐猴白毛边缘也有少量绿色残留。PPM 的原参考图为 JPEG，数值也会受参考边缘压缩影响。[双猫输入](https://huggingface.co/datasets/huggingface/documentation-images/blob/main/coco_sample.png) · [自行车样本来源](https://github.com/xuebinqin/DIS)

## 第一次要等多久

在 Windows 上，用每秒 2,000,000 字节的共享带宽服务新旧两套静态构建，每种组合从全新浏览器进程开始，用同一张双猫照片从点击处理计时到下载按钮可用。电脑 Chrome 由 57.90 秒降至 32.88 秒；390 × 844 触屏视口的 WebKit 由 57.25 秒降至 31.93 秒。实际公网耗时还取决于网络和设备。仓库提供手动运行的[正式站计时工作流](../.github/workflows/cutout-benchmark.yml)。

## 权重如何生成

每层卷积用 64 个 FP16 代表值和 8 位索引表示。ONNX 的 Cast 和 Gather 节点还原卷积核；输入分辨率、主干网络和后处理保持一致。ONNX 大小从 88,152,708 字节减至 44,199,292 字节，压缩分块共 23,768,028 字节。构建时会校验每块的长度、顺序和 SHA-256，浏览器还会校验解压后的模型字节。

原始 FP16 权重的拼接顺序见 [isnet.json](../public/cutout/models/isnet.json)。安装 NumPy 和 ONNX 后，可用下列命令从拼接好的文件生成轻量权重；网站日常构建直接使用仓库中的模型分块。

```sh
python scripts/compact-isnet.py original.onnx compact.onnx --package ./compact-export
```
