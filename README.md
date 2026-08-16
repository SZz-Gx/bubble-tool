缩放上限从原来的 2.5 倍（约 208%） 提升到 10 倍（约 833%），最小仍为 0.5 倍。语法检查已通过。

两点提示：

如果还想更大，直接改 MAX_SCALE=10 这个数字即可（定义在 bubble-tool.js 顶部第 30 行附近）。
极端放大时，大尺寸工程图（如 A0）的 canvas 会显著变大、占用较多内存，可能变卡——工程图一般在 833% 以内已经足够看细节，建议先用 10 倍试一下实际流畅度。

两项需求已完成。



改动
bubble-tool.js — 新增 GOLD_BORDER_COLOR='#d4af37'（金属金），气泡外圈描边
bubble-tool.html — 版本号 bump 到 v=20260813e（防缓存，确保你看到的是最新版）
实现说明

1. 气泡黑金色边框

在 drawInkMaskedCircle 里，画完气泡底色和「压线变黑」遮罩后，最后沿圆周描一圈金色 #d4af37
线宽 Math.max(1.5, r*0.12) —— 随气泡大小缩放，小气泡也有 1.5px 的清晰描边
预览层和导出 PDF 用的是同一个函数，所以导出时边框也会烧录进 PDF
2. 箭头跟随气泡颜色

检查确认：预览层的箭头（arr.style.borderColor = ... col）和导出时的箭头（drawArrow(..., colRgb)）都已经用气泡颜色，改气泡颜色时箭头会同步变
这一逻辑在之前「允许修改颜色」那轮就已实现，本轮确认无需再改
⚠️ 如果你之前看到「改了气泡颜色但箭头没变」，多半是浏览器缓存了旧版 JS——这次版本号已升到 e，请强刷一次页面（Ctrl+F5）再试。



两点可调项：

想要更暗/更纯的「黑金」色，改 bubble-tool.js 顶部第 323 行的 GOLD_BORDER_COLOR 即可
想要更粗/更细的描边，调整同函数里的 Math.max(1.5, r*0.12) 系数

根因
上一轮改动（「修改边框颜色以及填充色的默认色bug」）把气泡箭头的箭头头改成了用 pg.drawPolygon 画填充三角形，但 vendor/pdf-lib.min.js 是 pdf-lib 1.17.1，它没有 drawPolygon 这个方法。

只要 PDF 上有一个气泡，点「💾 导出 PDF」时 exportAnnotatedPDF 就会对每个气泡调用 drawArrow，走到 pg.drawPolygon(...) 时抛错：

TypeError: pg.drawPolygon is not a function

异常被 catch 捕获后只弹出 Toast「导出失败」，PDF 就下载不出来。

修复
在 bubble-tool.js 的 drawArrow 里，把 drawPolygon 换成 pdf-lib 1.17.1 支持的 drawSvgPath 来画三角形：

pg.drawSvgPath(`M ${x2} ${-y2} L ${w1.x} ${-w1.y} L ${w2.x} ${-w2.y} Z`, {
  color, borderColor, borderWidth: 0.8, opacity: fo, borderOpacity: 1,
});

关键点：drawSvgPath 内部会对 SVG path 做 scale(1,-1)（SVG 的 y 向下 → PDF 的 y 向上翻转），所以这里把 PDF 坐标的 y 取负，抵消翻转后正好落在原坐标，箭头方向不变。填充/描边透明度语义（opacity=填充、borderOpacity=描边）与原 drawPolygon 一致。

同时在 bubble-tool.html 里把 bubble-tool.js 的加载版本号从 v=20260813h bump 到 v=20260813i，避免浏览器缓存旧代码。



改动（bubble-tool.js）
新增 panCanvas(dir)：滚动 canvasScroll，步长取当前视口宽度的 5%（最小 30px），缩放后平移量随图纸自适应。

键盘平移：onKeyDown 里，WASD/上下左右键在没有目标气泡（既没选中气泡、也没进入右键"改方向"模式）时，改为平移 PDF；选中气泡时仍保持原有"改箭头方向"。

鼠标拖动平移：select 工具下，在画布空白处（没按到手柄/气泡/标注）按住拖动即平移 PDF；单击空白仍保留原来的"取消选中"行为。

收尾更稳：mouseup 从画布改绑到 window，拖出画布再松开也能正确结束拖拽/平移（顺带修复了原有拖拽移出画布可能卡住的小问题）。

交互规则：

选中气泡 → WASD 改方向、拖气泡仍是拖气泡；
未选中气泡 → WASD 平移、空白处拖动平移；
其他绘图工具（气泡/箭头/矩形/手绘等）按下仍是绘图，不受影响。