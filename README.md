# 有个性的汉字（hanzi）

用程序写出有个性的毛笔字：同一个字，每写一遍都不完全一样。字形以楷体为底，变化按书法结字和章法的规律来，不是随机乱抖。

## 能做什么

- **单字对比**：输入几个字，一次写出几遍，看每遍的不同。
- **整幅**：输入一首诗，竖排从右到左写成一幅字，带落款和印章。
- **写字习惯**：潦草度、倾斜、笔压、速度、笔锋（中锋/侧锋），毛笔或钢笔；“换一个人”换一套习惯。
- **字的结构**：结字变化、左右比例、上下比例、部件松紧、左右高低。
- **章法（整幅）**：大小变化、行气摆动、字距。
- 一笔一笔的书写动画；存成 PNG。

## 怎么写出来的

1. 每个字取它的笔画中线，以及从楷体字库轮廓量出的、沿笔画 13 处的真实宽度。
2. 按笔顺把字拆成左右或上下部件，按结构滑块调各部件的大小、间距和高低。
3. 按结字规律变化：找出主笔写得更长更重，其余笔画让位；中宫收紧、外围舒展；几道横不等长、不平行；几道竖有长短、有向背。
4. 按这个人的习惯整体调形，再加一点平滑的小抖动。
5. 按笔画类型（横、竖、撇、捺、点、提、钩、折）配写法：提按、转折顿笔、出锋或回锋；笔头是略扁的斜椭圆，所以横细竖粗；墨会轻轻洇开；写快时外侧笔毛先干，出现飞白。
6. 整幅模式：每列按字的真实高矮往下排，笔画多的字写大写细；相邻字大小错开、欹侧交替；蘸一次墨写几个字，由浓到枯；相邻两列按每一高度上的笔画边缘互相避让、穿插；落款跟着最后一列放，最后左右居中。

## 本地运行

```sh
npm install
npm run dev
```

打开 Wrangler 打印的本地地址。也可以直接用任意静态服务器打开 `public/`：

```sh
npx serve public
```

## 部署到 Cloudflare

这是一个纯静态站，用 Workers 的静态资源托管（没有 Worker 代码）：

```sh
npx wrangler login
npm run deploy
```

`public/_headers` 给笔画数据设了一天的浏览器缓存。

## 目录

```
public/index.html        整个网页（HTML、样式和脚本都在这一个文件里）
public/data/d00–d63.json 笔画数据，按字的编码分成 64 份，只加载用到的那几份
public/data/ARPHICPL.txt 笔画数据的许可证
scripts/build-data.py    从 hanzi-writer-data 生成 public/data 的脚本
wrangler.jsonc           Cloudflare 部署配置
```

重新生成笔画数据：

```sh
npm install          # 会装上 hanzi-writer-data@2.0.1
npm run data
```

## 数据来源和许可

笔画数据来自 [Make Me a Hanzi](https://github.com/skishore/makemeahanzi)，经 [hanzi-writer-data](https://github.com/chanind/hanzi-writer-data) 整理，约 9500 个常用字。它源自 Arphic 字库，按 [Arphic Public License](public/data/ARPHICPL.txt) 使用；`public/data/` 里的数据（包括量出的笔画宽度）是这份数据的衍生，继续按同一许可分发。

代码按 [MIT 许可证](LICENSE) 发布；`public/data/` 里的笔画数据不在 MIT 范围内，按 Arphic Public License 分发。
