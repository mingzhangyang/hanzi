# 有个性的汉字（hanzi）

用程序写出有个性的毛笔字：同一个字，每写一遍都不完全一样。字形以楷体为底，变化按书法结字和章法的规律来，不是随机乱抖。

## 能做什么

- **八种书风**：俊逸（取意二王、赵孟頫）、瘦劲（瘦金）、雄厚（颜真卿）、险峻（欧阳询）、方峻（魏碑）、跌宕（米芾、黄庭坚）、朴茂（苏轼）、小楷（钟繇、王羲之）。只取笔意，不是临摹。
- **单字对比**：输入几个字，一次写出几遍，看每遍的不同。
- **整幅**：输入一首诗，竖排从右到左写成一幅字，带落款、印章和引首章；幅式有自然、条幅、斗方、横披；可以加界格。最多 200 字。
- **纸墨**：宣纸墨书、磁青泥金（深蓝纸写金字）、红笺墨书（洒金红纸，写春联贺词）、红笺泥金、碑拓（黑底白字，有石花和剥蚀）、硬黄写经。
- **写字习惯**：潦草度、倾斜、笔压、速度、笔锋（中锋/侧锋），毛笔或钢笔；“换一个人”换一套习惯。
- **字的结构**：结字变化、左右比例、上下比例、部件松紧、左右高低。
- **章法（整幅）**：轻重大小、行气摆动、字距。
- 一笔一笔的书写动画；存成 PNG。

## 怎么写出来的

分四层，每层一个文件：

1. **书风**（`style.js`）：一个人的字是一整套路数，不是几个互不相干的随机数。每个人以一种书风为主，略带另一种，再加自己的小习惯；每写一遍，心情又略有不同（同字异形）。
2. **结字**（`structure.js`）：把楷体的笔画中线读成横、竖、撇、捺、点、提、钩这些段，每段拟合成一条干净的曲线；按笔顺拆成部件，左右相让；主笔伸展、中宫收紧、横不等长、竖有向背；最后让原来搭住的笔画仍旧搭住，字不会散。
3. **笔法**（`brush.js`）：笔头是一个带锋尖的水滴，按下变大、提起变小，转向时锋尖慢半拍；一笔的轮廓就是水滴扫过的地方，方头、折肩、钩尖、捺脚由此而来。收笔会带出指向下一笔的锋或牵丝；墨少时笔毛分开，露出飞白。小楷另有一套：锋尖先切入，横由尖渐重、斜着收住，平捺直下，钩短而含。
4. **章法**（`sheet.js`）：两到四字一组，组首蘸墨，由浓到枯；大小、轻重、欹侧前后照应；字距紧、行距宽，长笔伸进邻行的空处而不碰到字；落款看末行长短决定写在下面还是另起一行。加界格时，每行守在自己的格子里，落款也占一格。

## 在其他项目里用：“画一个字”模块

写字的部分是一组独立的 ES 模块，入口是 `public/lib/hanzi.js`，不依赖网页，没有构建步骤。网页本身也是用它写字的。给它一个字和一个种子，它就写出这个字、量出墨迹范围，并画到任何 2D 画布上。

在另一个项目里安装（从 GitHub 直接装）：

```sh
npm install github:mingzhangyang/hanzi
```

笔画数据要和你的网页放在一起（浏览器只按需取用到的那几份）。把 `node_modules/hanzi/public/data/` 复制到你项目的静态目录，例如 Vite 的 `public/hanzi-data/`。

```js
import { createLoader, write, draw } from 'hanzi';

const loader = createLoader({ baseUrl: '/hanzi-data/' });
const strokes = await loader.load('永');           // 数据里没有这个字时是 null

const glyph = write(strokes, { seed: 7, hand: 42, style: 'junyi', speed: 0.5, form: 0.6 });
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
| `write(strokes, options)` | 写一个字，返回纯数据（笔画和墨迹范围），可以保存或传给 Worker |
| `draw(ctx, glyph, { x, y, size, frac, color })` | 画到画布上；`frac` 从 0 到 1 用来做一笔一笔的动画 |
| `measure(glyph)` | 墨迹边界和按墨量算的重心 |
| `makeHand(seed, style?)` | 一个人的书风和习惯，同一个数字总是同一个人；`style` 指定书风 |
| `STYLES` | 八种书风的名字和参数：`junyi` `shoujin` `xionghou` `xianjun` `fangzhuo` `diedang` `pumao` `xiaokai`。小楷要用 `style` 指定，不会由数字随机选到 |
| `setCanvasFactory(fn)` | 在 Node 里用 `@napi-rs/canvas` 等库时，告诉模块怎么建草稿画布 |

`write` 的选项（都可省略）：`style` 书风（`hand` 是数字时有效）、`tool`（`'brush'` 或 `'pen'`）、`mess` 潦草度、`slant` 倾斜、`press` 笔压、`speed` 速度、`side` 笔锋、`form` 结字变化（都是 0 到 1），`lr`、`tb`、`gap`、`stag` 结构（-1 到 1），`tilt` 整字欹侧（度），`ink` 笔上还剩多少墨（1 刚蘸，0 将枯）。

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

### 整幅

章法在 `hanzi/sheet` 里，网页的整幅模式也用它。先排版，得到以 CSS 像素为单位的纯数据，再画：

```js
import { createLoader, makeHand } from 'hanzi';
import { readText, composeSheet, paintSheet } from 'hanzi/sheet';

const loader = createLoader({ baseUrl: '/hanzi-data/' });
const chars = async (text) => Promise.all(readText(text).map(async (c) => ({ ...c, strokes: await loader.load(c.c) })));

const sheet = composeSheet(
  { chars: await chars('海内存知己，天涯若比邻。'), sign: await chars('冬夜试笔'), seal: await chars('个性'), lead: await chars('自在') },
  { hand: makeHand(5, 'xionghou'), seed: 1, width: 640, format: 'scroll' });   // auto 自然、scroll 条幅、square 斗方、banner 横披
canvas.width = sheet.W * 2; canvas.height = sheet.H * 2;
paintSheet(canvas.getContext('2d'), sheet, 2);
```

`composeSheet` 还可以传 `paper`（`'xuan'` 宣纸墨书，`'indigo'` 磁青泥金，`'red'` 红笺墨书，`'redgold'` 红笺泥金，`'stele'` 碑拓，`'sutra'` 硬黄写经）和 `grid: true`（界格）。逐笔动画先用 `paintGround` 画纸和界格。

### 只要章法，不要纸

字要写进别处已经排好的版面（例如一张有背景图的卡片）时，用 `composeColumns`：分行和字号由你定，它安排大小、轻重、墨色浓枯、行气、穿插和牵丝，不画纸，也不加落款和印章。结果紧贴墨迹，宽 `w`、高 `h`。

```js
import { composeColumns, drawColumns, readText } from 'hanzi/sheet';

const lines = await Promise.all('床前明月光\n疑是地上霜'.split('\n').map(chars));   // 一行诗写成一列，空行空半列
const piece = composeColumns(lines, { hand: makeHand(5, 'junyi'), seed: 1, size: 48, height: 600 });   // 超过 height 的行自动折成几列
drawColumns(ctx, piece, { x: 40, y: 40, color: '#243d42' });
```

`drawColumns` 和 `draw` 一样遵守画布当前的变换、阴影和透明度；`color` 也可以是函数，参数是笔上还剩多少墨（1 饱、0 枯）。字号变化时用 `scale` 缩放同一个 `piece` 即可；只改 `height` 时把上次的结果传给 `previous`，分列没变就原样返回，不重写。

## 草书（试验中）

草书和楷书的字形不同，不能由楷书骨架抖出来，所以另有一种骨架：每一笔是一段连贯的笔势，几个控制点加笔压（`public/lib/cursive.js`，数据在 `public/data/cursive/`）。写出来的笔画交给同一支笔刷，所以笔法、枯湿、动画、画布接口都一样：`writeCursive(笔势, 选项)` 返回的结果可以直接传给 `draw`。

骨架用描帖工具 `trace.html` 做：载入古代字帖的扫描图，框出一个字，自动提出中线和笔顺（`public/lib/trace.js`），再手工修改，旁边实时预览，最后导出 JSON。

- `node scripts/cursive-trial.mjs 输出目录`：楷草对照、整幅试写、同字异形三张图
- `node scripts/trace-check.mjs 输出目录 [字]`：把笔刷写的字描回骨架，检查描得准不准；`--image 图.png` 描一张真的字图

这两个脚本要 `@napi-rs/canvas`（不在依赖里）。现在的 21 字是凭草法记忆手写的控制点，只用来验证流程。

## 行书（规则版试验）

行书和楷书字形大体一样，差在怎么写，所以不另做骨架，在楷书骨架和同一支笔刷上加三条规则（`public/lib/xing.js`）：

1. **连笔**：按笔顺，上一笔收尾离下一笔起笔近、顺路，就用牵丝连上；很近或两个都是小点时连成粗的一笔（合笔）；离得远、要往回走或会穿过别的笔画时，只把笔锋指向下一笔（笔断意连）。要连的笔，末端先向下一笔弯过去。
2. **简化**：点、短横、短撇变小，点转向下一笔；氵、灬、心的点这类连着的小笔画连成一笔。转折更圆，收笔少顿，露锋多。
3. **节奏**：连写的一串越写越快，越轻越干，出飞白；停笔后重新落笔、主笔和捺慢而重。

`writeXing(笔画, 选项)` 的参数和 `write` 一样，多一个 `run`（行书化程度，0 到 1，默认 0.75），返回的结果直接传给 `draw`；`links` 按笔顺给出每两笔之间是 `'thread'`（牵丝）、`'merge'`（合笔）、`'flick'`（笔断意连）还是 `null`（停笔）。

- `xing.html`：20 个常用字的楷书、行书规则版和参考字帖三格对照；参考图可以逐字上传，也可以载入一整页字帖逐字框出，只存在浏览器里。
- `node scripts/xing-trial.mjs 输出目录 [字] [行书化]`：出一张对照图，不用装任何东西（用 `scripts/raster.mjs` 这个纯 JS 小画布）。

规则只改笔与笔之间怎么走，不改字的结构，所以写出来是连笔的行楷。赵孟頫一类真行书里部件本身会变形、省并（例如“月”写成两笔、“氵”写成一条竖弧），这部分要靠描帖。

描帖版：`public/data/xing/traced.json` 里有 40 个字（两批，各 20），照赵孟頫《洛神赋》墨迹手工描出（每字出自帖中哪一处记在 `_from` 里）；帖里没有“天”，换成了“神”。要描更多字，用描帖工具 `trace.html`，书体选“行书”（地址加 `#xing`），描出的骨架和草书数据同一种格式，存在浏览器的行书字集里，导出后放进 `public/data/xing/traced.json`。`writeXingTraced(笔势, 选项)` 用同一支笔刷写它（`xing.js` 里，内部调 `writeCursive`，字形方正、潦草度低一些）。对比页的第三格有描帖骨架就用它写；描帖工具也能直接描对比页里放好的参考图（同一个网站、同一个浏览器）。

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
public/index.html        网页界面，写字和排版来自下面的模块
public/lib/hanzi.js      “画一个字”模块的入口，其他项目可以引用
public/lib/style.js      书风和个人习惯
public/lib/structure.js  读骨架、结字
public/lib/brush.js      笔法、飞白、绘制
public/lib/sheet.js      章法：整幅排版、落款、印章、纸
public/lib/util.js       随机数和几何小工具
index.d.ts、sheet.d.ts   类型说明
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
