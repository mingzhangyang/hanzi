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

## 在其他项目里用：“画一个字”模块

写字的部分是一个独立的 ES 模块 `public/lib/hanzi.js`，不依赖网页，没有构建步骤。网页本身也是用它写字的。给它一个字和一个种子，它就写出这个字、量出墨迹范围，并画到任何 2D 画布上。

在另一个项目里安装（从 GitHub 直接装）：

```sh
npm install github:mingzhangyang/hanzi
```

笔画数据要和你的网页放在一起（浏览器只按需取用到的那几份）。把 `node_modules/hanzi/public/data/` 复制到你项目的静态目录，例如 Vite 的 `public/hanzi-data/`。

```js
import { createLoader, write, draw } from 'hanzi';

const loader = createLoader({ baseUrl: '/hanzi-data/' });
const strokes = await loader.load('永');           // 数据里没有这个字时是 null

const glyph = write(strokes, { seed: 7, hand: 42, speed: 0.5, form: 0.6 });
draw(ctx, glyph, { x: 0, y: 0, size: 200 });       // 把 256×256 的字框画成 200 像素见方
console.log(glyph.box);                             // 墨迹范围和重心，排版时用
```

一步到位的写法：

```js
import { drawChar, createLoader } from 'hanzi';
await drawChar(ctx, '墨', { loader: createLoader({ baseUrl: '/hanzi-data/' }), seed: 1, x: 20, y: 20, size: 160 });
```

主要接口（类型见 `index.d.ts`）：

| 接口 | 作用 |
| --- | --- |
| `createLoader({ baseUrl, fetchChunk })` | 按需加载笔画数据；`load(字)`、`loadMany(文字)` |
| `write(strokes, options)` | 写一个字，返回纯数据（笔画、连带、墨迹范围），可以保存或传给 Worker |
| `draw(ctx, glyph, { x, y, size, frac, color })` | 画到画布上；`frac` 从 0 到 1 用来做一笔一笔的动画 |
| `measure(glyph)` | 墨迹边界和按墨量算的重心 |
| `makeHand(seed)` | 一个人的写字习惯，同一个数字总是同一个人 |
| `setCanvasFactory(fn)` | 在 Node 里用 `@napi-rs/canvas` 等库时，告诉模块怎么建草稿画布 |

`write` 的选项（都可省略）：`tool`（`'brush'` 或 `'pen'`）、`mess` 潦草度、`slant` 倾斜、`press` 笔压、`speed` 速度、`side` 笔锋、`form` 结字变化（都是 0 到 1），`lr`、`tb`、`gap`、`stag` 结构（-1 到 1），`tilt` 整字欹侧（度）。

同一个字、同一个 `seed`、同一个 `hand`、同样的选项，每次结果完全相同；换 `seed` 是同一个人再写一遍，换 `hand` 是换一个人。

在 Node 里（例如服务端出图）：

```js
import { createCanvas } from '@napi-rs/canvas';
import { readFile } from 'node:fs/promises';
import { createLoader, setCanvasFactory, write, draw } from 'hanzi';

setCanvasFactory((w, h) => createCanvas(w, h));
const loader = createLoader({
  fetchChunk: async (i) => JSON.parse(await readFile(
    new URL(`../node_modules/hanzi/public/data/d${String(i).padStart(2, '0')}.json`, import.meta.url), 'utf8')),
});
```

整幅排版（章法）目前还在 `public/index.html` 里，没有放进模块。

运行模块测试：

```sh
npm test
```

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
public/index.html        网页（界面、整幅排版），写字部分来自下面的模块
public/lib/hanzi.js      “画一个字”模块，其他项目可以引用
index.d.ts               模块的类型说明
tests/                   模块测试（npm test）
public/data/d00–d63.json 笔画数据，按字的编码分成 64 份，只加载用到的那几份
public/data/ARPHICPL.txt 笔画数据的许可证
scripts/build-data.py    从 hanzi-writer-data 生成 public/data 的脚本
scripts/make-images.mjs  用本模块画网站图标和分享图（public/icons、public/og.png）
public/robots.txt、sitemap.xml、manifest.webmanifest  搜索引擎和“添加到主屏幕”用
wrangler.jsonc           Cloudflare 部署配置
```

重新生成图标和分享图：

```sh
npm install --no-save @napi-rs/canvas
node scripts/make-images.mjs
```

重新生成笔画数据：

```sh
npm install          # 会装上 hanzi-writer-data@2.0.1
npm run data
```

## 数据来源和许可

笔画数据来自 [Make Me a Hanzi](https://github.com/skishore/makemeahanzi)，经 [hanzi-writer-data](https://github.com/chanind/hanzi-writer-data) 整理，约 9500 个常用字。它源自 Arphic 字库，按 [Arphic Public License](public/data/ARPHICPL.txt) 使用；`public/data/` 里的数据（包括量出的笔画宽度）是这份数据的衍生，继续按同一许可分发。

代码按 [MIT 许可证](LICENSE) 发布；`public/data/` 里的笔画数据不在 MIT 范围内，按 Arphic Public License 分发。
