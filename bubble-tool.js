/* ===== 工程气泡图 & PDF 标注工具 =====
 * 依赖：pdf.js (vendor/pdf.js) 渲染/解析；pdf-lib (vendor/pdf-lib.min.js) 导出烧录
 * 全部前端运行，PDF 不出境。坐标统一用画布百分比存储，导出时映射到 PDF 页坐标。
 */
'use strict';
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

/* ---------- Toast / Modal 工具 ---------- */
const Toast = (msg) => {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(Toast._t);
  Toast._t = setTimeout(() => (t.hidden = true), 2200);
};
const showModal = (title, def = '') =>
  new Promise((r) => {
    $('#modalTitle').textContent = title;
    $('#modalInput').value = def;
    $('#modalMask').hidden = false;
    const ok = () => {
      const v = $('#modalInput').value;
      $('#modalMask').hidden = true;
      r(v);
    };
    const c = () => {
      $('#modalMask').hidden = true;
      r(null);
    };
    $('#modalOk').onclick = ok;
    $('#modalCancel').onclick = c;
    $('#modalInput').onkeydown = (e) => {
      if (e.key === 'Enter') ok();
      if (e.key === 'Escape') c();
    };
  });
const showColorModal = (title, def = '#2f6feb') =>
  new Promise((r) => {
    $('#colorModalTitle').textContent = title;
    $('#colorModalInput').value = def;
    $('#colorModalMask').hidden = false;
    const ok = () => {
      const v = $('#colorModalInput').value;
      $('#colorModalMask').hidden = true;
      r(v);
    };
    const c = () => {
      $('#colorModalMask').hidden = true;
      r(null);
    };
    $('#colorModalOk').onclick = ok;
    $('#colorModalCancel').onclick = c;
    $('#colorModalInput').onkeydown = (e) => {
      if (e.key === 'Enter') ok();
      if (e.key === 'Escape') c();
    };
  });

/* ---------- 全局状态 ---------- */
const state = {
  pdfDoc: null,
  pageNum: 1,
  pageCount: 0,
  scale: 1.2,
  pdfBytes: null,
  fileName: '',
  tool: 'select',
  color: '#e74c3c',
  bubblesByPage: {},
  annByPage: {},
  bubbles: [],
  anns: [],
  selectedBubbleId: null,
  draftBubble: null,
  selectedAnnIndex: null,
  drawing: null,
  dragHandle: null,
  pan: null,
  _mouse: null,
  history: [],
  tourStep: 0,
};
/* 缩放范围：MIN/MAX 为相对基准视图（state.scale=1.2 时显示 100%）的倍数。
 * MAX 从旧版 2.5 提升到 10，便于放大查看工程图细节（约 833%）。 */
const MIN_SCALE = 0.5,
  MAX_SCALE = 10;
/* T 键 + 滚轮调透明度的手势状态（模块级，供 keydown/keyup/wheel 共享） */
let tKeyDown = false,
  tKeyScrolled = false;
const TOUR = [
  {
    title: '欢迎使用工程气泡图标注工具',
    desc: '本向导用 6 步带你快速上手。随时可点右上角「帮助」再次查看。',
    spot: null,
  },
  {
    title: '① 加载 PDF',
    desc: '将本地 PDF 拖入页面，或点击「选择文件」。文件仅在浏览器内解析，不会上传。',
    spot: '#dropZone',
  },
  {
    title: '② 选择工具',
    desc: '顶部工具栏常驻。点击或按快捷键（B 气泡 / T 文本 / A 箭头 / R 矩形 / C 圆 / D 手绘 / H 高亮 / U 下划线），在 PDF 上点击操作。',
    spot: '#toolbar',
  },
  {
    title: '③ 气泡标注（核心）',
    desc: '切换到「气泡」工具后在图纸上点击即添加气泡；也可右键 PDF → 添加气泡。单击选中气泡后：拖外侧 ↻ 手柄 360° 旋转箭头、拖右下角方块调大小；双击改编号。',
    spot: '#canvasWrap',
  },
  {
    title: '④ 编辑与批量',
    desc: '选中标注后拖橙色方块手柄可调整大小；Ctrl+滚轮可缩放图纸（序号随图纸移动）。右侧面板可逐条定位/删除气泡与标注，「批量」页支持编号区间整体 +n。',
    spot: '.side-panel',
  },
  {
    title: '⑤ 保存与导出',
    desc: '底部「💾 导出 PDF」将把气泡与标注烧录到 PDF 各页对应位置并下载；也可导出/导入 JSON 配置备份。',
    spot: '#exportPdfBtn',
  },
];

/* ---------- 初始化 ---------- */
/* 注意：bubble-tool.js 由 HTML 动态注入，执行时机可能在 DOMContentLoaded 之前或之后，
 * 因此不能只监听 DOMContentLoaded —— 需按 readyState 分情况初始化。 */
function init() {
  bindEvents();
  /* 打开页面即用、无弹窗：不自动弹出新手引导（用户可点右上角「帮助」随时查看） */
}
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

function bindEvents() {
  /* 拖拽上传 */
  const dz = $('#dropZone');
  ['dragenter', 'dragover'].forEach((e) =>
    dz.addEventListener(e, (ev) => {
      ev.preventDefault();
      dz.querySelector('.drop-inner').classList.add('drag');
    })
  );
  ['dragleave', 'drop'].forEach((e) =>
    dz.addEventListener(e, (ev) => {
      ev.preventDefault();
      dz.querySelector('.drop-inner').classList.remove('drag');
    })
  );
  dz.addEventListener('drop', (ev) => {
    const f = ev.dataTransfer.files[0];
    if (f && f.type === 'application/pdf') loadPDF(f);
  });
  $('#pickFileBtn').addEventListener('click', () => $('#fileInput').click());
  $('#fileInput').addEventListener('change', (ev) => {
    const f = ev.target.files[0];
    if (f) loadPDF(f);
  });

  /* 工具栏 */
  $$('.tool-btn[data-tool]').forEach((b) =>
    b.addEventListener('click', () => setTool(b.dataset.tool))
  );
  $('#colorPicker').addEventListener('input', (e) => (state.color = e.target.value));
  /* 选中气泡时，工具栏颜色选择器用于修改该气泡颜色（change 确认时记一次历史，便于撤销） */
  $('#colorPicker').addEventListener('change', (e) => {
    const sb = state.bubbles.find((b) => b.id === state.selectedBubbleId);
    if (sb) changeBubbleColor(sb, e.target.value);
  });
  $('#undoBtn').addEventListener('click', undo);
  /* 清页直接执行、不再弹确认框（可撤销），保持无弹窗体验 */
  $('#clearPageBtn').addEventListener('click', () => {
    pushHistory();
    state.annByPage[state.pageNum] = [];
    syncPageData();
    redraw();
    renderAnnList();
    Toast('已清除当前页标注（可撤销）');
  });

  /* 分页/缩放 */
  $('#firstPage').addEventListener('click', () => goPage(1));
  $('#prevPage').addEventListener('click', () => goPage(state.pageNum - 1));
  $('#nextPage').addEventListener('click', () => goPage(state.pageNum + 1));
  $('#lastPage').addEventListener('click', () => goPage(state.pageCount));
  $('#pageInput').addEventListener('change', (e) => goPage(+e.target.value));
  $('#zoomIn').addEventListener('click', () => {
    state.scale = Math.min(MAX_SCALE, state.scale + 0.15);
    renderPage();
  });
  $('#zoomOut').addEventListener('click', () => {
    state.scale = Math.max(MIN_SCALE, state.scale - 0.15);
    renderPage();
  });
  /* Ctrl+滚轮缩放图纸；Shift+滚轮调整选中气泡大小（向上变大向下变小）；
   * 按住 T + 滚轮调整选中气泡透明度；气泡/标注按百分比存储，缩放重绘时序号随之移动 */
  let zooming = false,
    zoomDirty = false,
    zoomAnchor = null;
  let sizeScrollTimer = null,
    sizeScrollPushed = false;
  let opacityScrollTimer = null,
    opacityScrollPushed = false;
  $('#canvasScroll').addEventListener(
    'wheel',
    (ev) => {
      if (ev.ctrlKey) {
        ev.preventDefault();
        /* 记录鼠标指向的图纸内容点（百分比）与鼠标在视口中的位置，缩放后据此调整滚动，实现以鼠标为焦点缩放 */
        const scroll = $('#canvasScroll');
        const sr = scroll.getBoundingClientRect();
        const p = eventToStage(ev);
        zoomAnchor = {
          mx: ev.clientX - sr.left,
          my: ev.clientY - sr.top,
          pctX: p.x / state.pageInfo.w,
          pctY: p.y / state.pageInfo.h,
        };
        state.scale = Math.max(
          MIN_SCALE,
          Math.min(MAX_SCALE, state.scale + (ev.deltaY < 0 ? 0.15 : -0.15))
        );
        zoomDirty = true;
        if (zooming) return;
        zooming = true;
        (async () => {
          while (zoomDirty) {
            zoomDirty = false;
            await renderPage();
            if (zoomAnchor) {
              const st = $('#canvasStage').getBoundingClientRect();
              const sr2 = scroll.getBoundingClientRect();
              const ox = st.left - sr2.left + scroll.scrollLeft;
              const oy = st.top - sr2.top + scroll.scrollTop;
              scroll.scrollLeft = ox + zoomAnchor.pctX * state.pageInfo.w - zoomAnchor.mx;
              scroll.scrollTop = oy + zoomAnchor.pctY * state.pageInfo.h - zoomAnchor.my;
            }
          }
          zooming = false;
        })();
        return;
      }
      if (ev.shiftKey) {
        const b = state.bubbles.find((x) => x.id === state.selectedBubbleId);
        if (b) {
          ev.preventDefault();
          if (!sizeScrollPushed) {
            sizeScrollPushed = true;
            pushHistory();
          }
          clearTimeout(sizeScrollTimer);
          sizeScrollTimer = setTimeout(() => {
            sizeScrollPushed = false;
          }, 400);
          const px = Math.max(10, bubbleSizePx(b) + (ev.deltaY < 0 ? 4 : -4));
          b.size = +((px / state.pageInfo.w) * 100).toFixed(2);
          renderBubbles();
          drawOverlay();
        }
        return;
      }
      if (tKeyDown) {
        const b = state.bubbles.find((x) => x.id === state.selectedBubbleId);
        if (b) {
          ev.preventDefault();
          tKeyScrolled = true;
          if (!opacityScrollPushed) {
            opacityScrollPushed = true;
            pushHistory();
          }
          clearTimeout(opacityScrollTimer);
          opacityScrollTimer = setTimeout(() => {
            opacityScrollPushed = false;
          }, 400);
          const cur = bubbleOpacity(b);
          b.opacity = +Math.max(0, Math.min(1, cur + (ev.deltaY < 0 ? 0.05 : -0.05))).toFixed(2);
          renderBubbles();
          drawOverlay();
          renderBubbleList();
        }
        return;
      }
    },
    { passive: false }
  );

  /* 导出/导入 */
  $('#exportPdfBtn').addEventListener('click', exportAnnotatedPDF);
  $('#exportJsonBtn').addEventListener('click', exportJSON);
  $('#importJsonBtn').addEventListener('click', importJSON);
  $('#helpBtn').addEventListener('click', startTour);

  /* 面板 tab */
  $$('.panel-tab').forEach((t) =>
    t.addEventListener('click', () => {
      $$('.panel-tab').forEach((x) => x.classList.toggle('active', x === t));
      $$('.panel-page').forEach((p) => (p.hidden = p.dataset.tab !== t.dataset.tab));
    })
  );

  /* 批量 */
  $('#batchApply').addEventListener('click', batchOffset);

  /* 画布交互 */
  const stage = $('#canvasStage');
  stage.addEventListener('mousedown', onStageMouseDown);
  stage.addEventListener('mousemove', onStageMouseMove);
  /* mouseup 绑定在 window：即使拖出画布松开，也能正确结束拖拽/平移 */
  window.addEventListener('mouseup', onStageMouseUp);
  stage.addEventListener('contextmenu', onStageContextMenu);
  $('#canvasStage').addEventListener('dblclick', onStageDblClick);

  /* 键盘 */
  window.addEventListener('keydown', onKeyDown);
  /* 松开 T 键：若期间没有用滚轮调过透明度，则按单击 T 处理（切换文本工具） */
  window.addEventListener('keyup', (ev) => {
    if (ev.key.toLowerCase() === 't' && !['INPUT', 'TEXTAREA'].includes(ev.target.tagName)) {
      if (tKeyDown && !tKeyScrolled) setTool('text');
      tKeyDown = false;
      tKeyScrolled = false;
    }
  });

  /* 文本弹窗 */
  $('#textModalOk').addEventListener('click', () => {
    const v = $('#textModalInput').value.trim();
    if (v) finishText(v);
    $('#textModalMask').hidden = true;
  });
  $('#textModalCancel').addEventListener('click', () => {
    $('#textModalMask').hidden = true;
    state.drawing = null;
  });
  $('#textModalMask').addEventListener('click', (e) => {
    if (e.target === $('#textModalMask')) $('#textModalMask').hidden = true;
  });

  /* 右键菜单 */
  $('#ctxMenu').addEventListener('click', onCtxMenuClick);
  document.addEventListener('click', () => ($('#ctxMenu').hidden = true));

  /* 弹窗：点击遮罩关闭 */
  $('#modalMask').addEventListener('click', (e) => {
    if (e.target === $('#modalMask')) $('#modalMask').hidden = true;
  });
  $('#colorModalMask').addEventListener('click', (e) => {
    if (e.target === $('#colorModalMask')) $('#colorModalMask').hidden = true;
  });

  /* 手绘采点（实时预览） */
  $('#canvasStage').addEventListener('mousemove', (ev) => {
    if (state.drawing && state.drawing.type === 'draw') {
      state.drawing.pts.push(eventToStage(ev));
      drawOverlay();
    }
  });

  /* 新手引导按钮 */
  $('#tourNext').addEventListener('click', () => {
    state.tourStep++;
    if (state.tourStep >= TOUR.length) {
      $('#tourMask').hidden = true;
      $('#tourSpot').hidden = true;
      localStorage.setItem('bubbleTourDone', '1');
      Toast('引导结束，开始使用吧');
    } else showTourStep();
  });
  $('#tourSkip').addEventListener('click', () => {
    $('#tourMask').hidden = true;
    $('#tourSpot').hidden = true;
    localStorage.setItem('bubbleTourDone', '1');
  });
}

/* ---------- PDF 加载与渲染 ---------- */
async function loadPDF(file) {
  Toast('正在解析 PDF…');
  state.fileName = file.name.replace(/\.pdf$/i, '');
  const raw = new Uint8Array(await file.arrayBuffer());
  /* pdf.js 的 getDocument 会通过 transferable 把 Uint8Array 的底层 ArrayBuffer 转移给
   * worker（原 buffer 被 detach 清空），导致后面 pdf-lib 导出拿不到数据。
   * 因此这里为导出保留一份独立副本。 */
  state.pdfBytes = raw.slice();
  // workerSrc 由 HTML 头部模块脚本统一设置（本地 vendor mjs 优先，回退 CDN）
  state.pdfDoc = await pdfjsLib.getDocument(raw).promise;
  state.pageCount = state.pdfDoc.numPages;
  state.pageNum = 1;
  state.bubblesByPage = state.bubblesByPage || {};
  state.annByPage = state.annByPage || {};
  for (let i = 1; i <= state.pageCount; i++) {
    if (!state.bubblesByPage[i]) state.bubblesByPage[i] = [];
    if (!state.annByPage[i]) state.annByPage[i] = [];
  }
  $('#fileLabel').textContent = file.name;
  $('#pageCount').textContent = state.pageCount;
  $('#dropZone').hidden = true;
  $('#workspace').hidden = false;
  await renderPage();
  Toast('PDF 已加载，开始标注吧');
}
async function renderPage() {
  if (!state.pdfDoc) return;
  const page = await state.pdfDoc.getPage(state.pageNum);
  const vw = Math.min(900, Math.max(500, Math.floor(window.innerWidth - 340)));
  const baseScale = vw / page.view[2];
  const scale = baseScale * state.scale;
  const viewport = page.getViewport({ scale });
  const c = $('#pdfCanvas');
  c.width = viewport.width;
  c.height = viewport.height;
  c.style.width = viewport.width + 'px';
  c.style.height = viewport.height + 'px';
  await page.render({ canvasContext: c.getContext('2d'), viewport }).promise;
  /* overlay 同步尺寸：三层（pdfCanvas/overlayCanvas/bubbleLayer）都用同一 viewport 尺寸，
   * 并让 canvasStage 不随 flex 收缩，否则缩放时 PDF 内容与标注层错位 */
  const ov = $('#overlayCanvas');
  ov.width = viewport.width;
  ov.height = viewport.height;
  ov.style.width = viewport.width + 'px';
  ov.style.height = viewport.height + 'px';
  const bbg = $('#bubbleBgCanvas');
  bbg.width = viewport.width;
  bbg.height = viewport.height;
  bbg.style.width = viewport.width + 'px';
  bbg.style.height = viewport.height + 'px';
  $('#canvasStage').style.width = viewport.width + 'px';
  $('#canvasStage').style.height = viewport.height + 'px';
  state.viewport = viewport;
  state.pageInfo = { w: viewport.width, h: viewport.height, scale };
  $('#pageInput').value = state.pageNum;
  $('#zoomInfo').textContent = Math.round((state.scale / 1.2) * 100) + '%';
  syncPageData();
  redraw();
  renderBubbleList();
  renderAnnList();
}
function goPage(n) {
  if (!state.pdfDoc) return;
  state.pageNum = Math.max(1, Math.min(state.pageCount, n | 0));
  renderPage();
}
function syncPageData() {
  state.bubbles = state.bubblesByPage[state.pageNum] || (state.bubblesByPage[state.pageNum] = []);
  state.anns = state.annByPage[state.pageNum] || (state.annByPage[state.pageNum] = []);
}

/* ---------- 工具切换 ---------- */
function setTool(t) {
  state.tool = t;
  $$('.tool-btn[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  const hint = {
    select: '选择/拖拽',
    bubble: '气泡：点击图纸添加标签',
    text: '文本：点击位置输入文字',
    arrow: '箭头：拖拽绘制',
    rect: '空心矩形：拖拽绘制',
    circle: '空心圆：拖拽绘制',
    line: '直线：拖拽绘制',
    draw: '自由手绘：拖拽绘制',
    highlight: '高亮：框选文字区域',
    underline: '下划线：框选文字区域',
  };
  $('#canvasHint').textContent = '当前工具：' + hint[t];
  $('#canvasStage').style.cursor =
    t === 'select' ? 'default' : t === 'draw' ? 'crosshair' : 'crosshair';
}

/* ---------- 坐标转换 ---------- */
function eventToStage(ev) {
  const r = $('#canvasStage').getBoundingClientRect();
  return { x: ev.clientX - r.left, y: ev.clientY - r.top };
}
function toPct(p) {
  return {
    x: +((p.x / state.pageInfo.w) * 100).toFixed(2),
    y: +((p.y / state.pageInfo.h) * 100).toFixed(2),
  };
}
function pctToPx(pct) {
  return { x: (pct.x / 100) * state.pageInfo.w, y: (pct.y / 100) * state.pageInfo.h };
}

/* ---------- 画布交互 ---------- */
function onStageMouseDown(ev) {
  if (ev.button !== 0) return;
  const p = eventToStage(ev);
  if (state.tool === 'bubble') {
    addBubble(p);
    return;
  }
  if (state.tool === 'text') {
    state.drawing = { type: 'text', x1: p.x, y1: p.y };
    $('#textModalInput').value = '';
    $('#textModalMask').hidden = false;
    $('#textModalInput').focus();
    return;
  }
  if (['arrow', 'rect', 'circle', 'line'].includes(state.tool)) {
    state.drawing = { type: state.tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y, color: state.color };
    return;
  }
  if (state.tool === 'draw') {
    state.drawing = { type: 'draw', pts: [{ x: p.x, y: p.y }], color: state.color };
    return;
  }
  if (state.tool === 'highlight' || state.tool === 'underline') {
    state.drawing = {
      type: state.tool,
      x1: p.x,
      y1: p.y,
      x2: p.x,
      y2: p.y,
      color: state.tool === 'highlight' ? '#ffe066' : '#e74c3c',
    };
    return;
  }
  /* select: 优先调整手柄（旋转/缩放），其次气泡拖拽，再次标注选中，空白处取消全部选中 */
  const h = hitHandle(p);
  if (h) {
    state.dragHandle = h;
    h.moved = false;
    if (h.kind.startsWith('bubble-')) {
      state.selectedBubbleId = h.bubble.id;
      state.selectedAnnIndex = null;
      state._dirBubble = null;
    } else {
      state.selectedBubbleId = null;
      state._dirBubble = null;
      state.selectedAnnIndex = h.idx;
    }
    redraw();
    renderAnnList();
    return;
  }
  const b = hitBubble(p);
  if (b) {
    state.dragBubble = b;
    state.dragMoved = false;
    state.dragOff = { x: p.x - pctToPx(b).x, y: p.y - pctToPx(b).y };
    selectBubble(b.id);
  } else {
    const idx = hitAnn(p);
    if (idx !== null) {
      state.selectedBubbleId = null;
      state._dirBubble = null;
      state.selectedAnnIndex = idx;
      redraw();
      renderAnnList();
    } else {
      /* 空白处：进入平移模式（拖动平移 PDF，单击取消选中，见 onStageMouseUp） */
      const sc = $('#canvasScroll');
      state.pan = {
        x: ev.clientX,
        y: ev.clientY,
        sl: sc.scrollLeft,
        st: sc.scrollTop,
        moved: false,
      };
    }
  }
}
function onStageMouseMove(ev) {
  state._mouse = eventToStage(ev);
  /* 平移模式：拖动空白处平移 PDF 视图 */
  if (state.pan) {
    const dx = ev.clientX - state.pan.x,
      dy = ev.clientY - state.pan.y;
    if (!state.pan.moved && Math.hypot(dx, dy) > 3) state.pan.moved = true;
    if (state.pan.moved) {
      $('#canvasScroll').scrollLeft = state.pan.sl - dx;
      $('#canvasScroll').scrollTop = state.pan.st - dy;
    }
    return;
  }
  if (!state.drawing && !state.dragBubble && !state.dragHandle) return;
  const p = state._mouse;
  if (state.dragHandle) {
    if (!state.dragHandle.moved) {
      state.dragHandle.moved = true;
      pushHistory();
    }
    applyHandleDrag(state.dragHandle, p);
    redraw();
    return;
  }
  if (state.dragBubble) {
    if (!state.dragMoved) {
      state.dragMoved = true;
      pushHistory();
    }
    const px = p.x - state.dragOff.x,
      py = p.y - state.dragOff.y;
    state.dragBubble.x = +((px / state.pageInfo.w) * 100).toFixed(2);
    state.dragBubble.y = +((py / state.pageInfo.h) * 100).toFixed(2);
    renderBubbles();
    return;
  }
  /* 拖拽标注过程中只重绘 overlay 层（实时预览），不重建气泡 DOM，保证流畅 */
  if (state.drawing.x2 !== undefined) {
    state.drawing.x2 = p.x;
    state.drawing.y2 = p.y;
    drawOverlay();
  }
}
function onStageMouseUp() {
  if (state.dragHandle) {
    state.dragHandle = null;
    renderBubbleList();
    renderAnnList();
    return;
  }
  if (state.dragBubble) {
    state.dragBubble = null;
    renderBubbleList();
    return;
  }
  if (state.pan) {
    const wasMoved = state.pan.moved;
    state.pan = null;
    if (!wasMoved) {
      /* 空白处单击（未拖动）：取消所有选中（保留原行为） */
      if (state.selectedBubbleId || state._dirBubble || state.selectedAnnIndex !== null) {
        state.selectedBubbleId = null;
        state._dirBubble = null;
        state.selectedAnnIndex = null;
        redraw();
        renderAnnList();
      }
    }
    return;
  }
  if (!state.drawing) return;
  const d = state.drawing;
  if (d.type === 'draw') {
    if (d.pts.length > 1) {
      pushHistory();
      state.anns.push({ ...d, ptsPct: d.pts.map(toPct) });
    }
  } else if (['arrow', 'rect', 'circle', 'line'].includes(d.type)) {
    if (Math.hypot(d.x2 - d.x1, d.y2 - d.y1) > 4) {
      pushHistory();
      state.anns.push({
        ...d,
        x1Pct: toPct({ x: d.x1, y: d.y1 }).x,
        y1Pct: toPct({ x: d.x1, y: d.y1 }).y,
        x2Pct: toPct({ x: d.x2, y: d.y2 }).x,
        y2Pct: toPct({ x: d.x2, y: d.y2 }).y,
      });
    }
  } else if (d.type === 'highlight' || d.type === 'underline') {
    if (Math.hypot(d.x2 - d.x1, d.y2 - d.y1) > 4) {
      pushHistory();
      state.anns.push({
        ...d,
        x1Pct: toPct({ x: d.x1, y: d.y1 }).x,
        y1Pct: toPct({ x: d.x1, y: d.y1 }).y,
        x2Pct: toPct({ x: d.x2, y: d.y2 }).x,
        y2Pct: toPct({ x: d.x2, y: d.y2 }).y,
      });
    }
  }
  state.drawing = null;
  redraw();
  renderAnnList();
}
function onStageDblClick(ev) {
  const p = eventToStage(ev);
  const b = hitBubble(p);
  if (b) editBubbleNumber(b);
}

/* ---------- 气泡 CRUD ---------- */
function nextBubbleNum() {
  const nums = state.bubbles.map((b) => b.num);
  let n = 1;
  while (nums.includes(n)) n++;
  return n;
}
function addBubble(p) {
  const b = {
    id: 'b' + Date.now(),
    num: nextBubbleNum(),
    x: +((p.x / state.pageInfo.w) * 100).toFixed(2),
    y: +((p.y / state.pageInfo.h) * 100).toFixed(2),
    dir: 'up',
    color: DEFAULT_BUBBLE_COLOR,
    borderColor: GOLD_BORDER_COLOR,
    opacity: 0,
  };
  pushHistory();
  state.bubbles.push(b);
  renderBubbles();
  renderBubbleList();
  selectBubble(b.id);
  Toast('已添加气泡 #' + b.num);
}
function changeBubbleColor(b, color) {
  if (!b) return;
  const v = /^#[0-9a-fA-F]{6}$/.test(color) ? color : DEFAULT_BUBBLE_COLOR;
  pushHistory();
  b.color = v;
  renderBubbles();
  drawOverlay();
  renderBubbleList();
}
function changeBubbleBorderColor(b, color) {
  if (!b) return;
  const v = /^#[0-9a-fA-F]{6}$/.test(color) ? color : GOLD_BORDER_COLOR;
  pushHistory();
  b.borderColor = v;
  renderBubbles();
  drawOverlay();
  renderBubbleList();
}
async function editBubbleFillColor(b) {
  const v = await showColorModal('修改气泡填充色', bubbleColor(b));
  if (v == null) return;
  changeBubbleColor(b, v);
}
async function editBubbleBorderColor(b) {
  const v = await showColorModal('修改气泡边框色（箭头轮廓随此色）', bubbleBorderColor(b));
  if (v == null) return;
  changeBubbleBorderColor(b, v);
}
function hitBubble(p) {
  for (const b of state.bubbles) {
    const c = pctToPx(b);
    if (Math.hypot(p.x - c.x, p.y - c.y) <= Math.max(20, bubbleSizePx(b) / 2 + 4)) return b;
  }
  return null;
}
function selectBubble(id) {
  state.selectedBubbleId = id;
  state.selectedAnnIndex = null;
  renderBubbles();
}
function deleteBubble(id) {
  pushHistory();
  state.bubbles = state.bubbles.filter((b) => b.id !== id);
  if (state.selectedBubbleId === id) state.selectedBubbleId = null;
  renderBubbles();
  renderBubbleList();
}
function changeBubbleAngle(b, angle) {
  pushHistory();
  b.angle = +angle.toFixed(1);
  b.dir = nearestDir(angle);
  renderBubbles();
  renderBubbleList();
}
function changeBubbleSize(b, size) {
  pushHistory();
  b.size = +Math.max(0.1, size).toFixed(2);
  renderBubbles();
  drawOverlay();
  renderBubbleList();
}
function changeBubbleOpacity(b, opacity) {
  if (!b) return;
  const v = Math.max(0, Math.min(1, +opacity || 0));
  pushHistory();
  b.opacity = +v.toFixed(2);
  renderBubbles();
  drawOverlay();
  renderBubbleList();
}
async function editBubbleOpacity(b) {
  const cur = Math.round((1 - bubbleOpacity(b)) * 100);
  const v = await showModal('修改气泡透明度（0~100，100=完全透明）', String(cur));
  if (v == null) return;
  const n = +v;
  if (isNaN(n) || n < 0 || n > 100) return Toast('透明度须为 0~100');
  changeBubbleOpacity(b, 1 - n / 100);
}
async function editBubbleNumber(b) {
  const v = await showModal('修改气泡编号（#' + b.num + '）', String(b.num));
  if (v == null) return;
  const n = +v;
  if (!n || n <= 0) return Toast('编号须为正整数');
  if (state.bubbles.some((x) => x.num === n && x.id !== b.id))
    return Toast('编号 ' + n + ' 已存在');
  pushHistory();
  b.num = n;
  renderBubbles();
  renderBubbleList();
}
function batchOffset() {
  const from = $('#batchFrom').value === '' ? null : +$('#batchFrom').value;
  const to = $('#batchTo').value === '' ? null : +$('#batchTo').value;
  const n = +$('#batchN').value || 0;
  if (!n) return;
  const arr = state.bubbles.filter(
    (b) => (from == null || b.num >= from) && (to == null || b.num <= to)
  );
  if (!arr.length) return Toast('没有符合条件的编号区间');
  /* 先模拟偏移，检测冲突；有冲突则不修改任何数据 */
  const next = new Map(arr.map((b) => [b.id, b.num + n]));
  const all = state.bubbles.map((b) => next.get(b.id) ?? b.num);
  if (new Set(all).size !== all.length) return Toast('偏移后存在编号冲突，未执行任何修改');
  pushHistory();
  arr.forEach((b) => (b.num += n));
  renderBubbles();
  renderBubbleList();
  Toast('已对 ' + (from ?? 'min') + '~' + (to ?? 'max') + ' 整体 +' + n);
}

/* ---------- 渲染：气泡 + 标注 overlay ---------- */
function redraw() {
  drawOverlay();
  renderBubbles();
}
/* 气泡角度：优先 angle(度,0=上、顺时针)，旧数据用 dir 映射 */
function bubbleAngle(b) {
  if (b.angle !== undefined) return b.angle;
  return { up: 0, right: 90, down: 180, left: 270 }[b.dir || 'up'];
}
/* 气泡尺寸：size 为直径占页面宽度百分比，渲染时按当前视口宽度换算，
 * 这样缩放图纸时气泡与图纸等比例放大缩小（位置和大小都跟随图纸） */
const DEFAULT_BUBBLE_SIZE_PCT = 3.15; /* 默认直径约占页面宽 3.15%（≈34px @ 100% 缩放、约 1080px 视口） */
const DEFAULT_BUBBLE_COLOR = '#2f6feb'; /* 气泡默认颜色（与旧版 --primary 一致） */
/* 墨水检测阈值：PDF 像素亮度低于此值视为「线条/图像」内容（黑白工程图：白底≈255、墨线≈0）。
 * 取值偏宽松，以覆盖灰色扫描件与抗锯齿细线。 */
const INK_THRESHOLD = 200;
const GOLD_BORDER_COLOR = '#245ccc'; /* 气泡外描边 */
function bubbleSizePx(b) {
  return ((b.size !== undefined ? b.size : DEFAULT_BUBBLE_SIZE_PCT) / 100) * state.pageInfo.w;
}
function nearestDir(angle) {
  angle = ((angle % 360) + 360) % 360;
  if (angle >= 315 || angle < 45) return 'up';
  if (angle < 135) return 'right';
  if (angle < 225) return 'down';
  return 'left';
}
function renderBubbles() {
  drawBubbleBackgrounds();
  const layer = $('#bubbleLayer');
  layer.innerHTML = '';
  state.bubbles.forEach((b) => {
    const c = pctToPx(b);
    const size = bubbleSizePx(b);
    const col = bubbleColor(b);
    const el = document.createElement('div');
    el.className = 'bubble' + (state.selectedBubbleId === b.id ? ' selected' : '');
    el.style.left = c.x + 'px';
    el.style.top = c.y + 'px';
    el.style.width = size + 'px';
    el.style.height = size + 'px';
    el.style.fontSize = Math.max(8, Math.round(size * 0.4)) + 'px';
    const num = document.createElement('span');
    num.className = 'num';
    num.style.color = complementColor(col);
    num.textContent = b.num;
    el.appendChild(num);
    /* 箭头旋转层绕气泡中心旋转，实现 360° 任意指向 */
    const rot = document.createElement('div');
    rot.className = 'arrow-rot';
    rot.style.transform = 'rotate(' + bubbleAngle(b) + 'deg)';
    const borderCol = bubbleBorderColor(b);
    const aw = Math.max(4, Math.round(size * 0.2)),
      al = Math.max(6, Math.round(size * 0.35));
    /* 箭头用 SVG：主体填充色 = 气泡色，轮廓色 = 气泡边框色（随气泡一起变） */
    const svgNS = 'http://www.w3.org/2000/svg';
    const arr = document.createElementNS(svgNS, 'svg');
    arr.setAttribute('class', 'arrow');
    arr.setAttribute('width', aw * 2);
    arr.setAttribute('height', al);
    const poly = document.createElementNS(svgNS, 'polygon');
    poly.setAttribute('points', aw + ',0 ' + aw * 2 + ',' + al + ' 0,' + al);
    poly.setAttribute('fill', col);
    poly.setAttribute('fill-opacity', bubbleOpacity(b)); /* 填充透明度随气泡，默认透明只留轮廓 */
    poly.setAttribute('stroke', borderCol);
    poly.setAttribute('stroke-width', Math.max(1.2, Math.round(size * 0.05)));
    poly.setAttribute('stroke-linejoin', 'round');
    arr.appendChild(poly);
    rot.appendChild(arr);
    el.appendChild(rot);
    /* 注意：mousedown 不阻止冒泡，让 canvasStage 的选择/拖拽逻辑统一处理；
     * contextmenu 也不阻止冒泡（仅 preventDefault 防浏览器菜单），
     * 让 onStageContextMenu 统一设置 ctxTarget，否则气泡上的右键菜单项全部失效 */
    el.addEventListener('mousedown', (ev) => {
      selectBubble(b.id);
    });
    el.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      selectBubble(b.id);
    });
    layer.appendChild(el);
  });
}
/* ---------- 气泡背景：逐像素墨水遮罩（压到线条/图像处变黑） ---------- */
/* 在 targetCtx 上画一个填充 fillColor 的圆，并对 srcCanvas 上对应位置亮度低于 INK_THRESHOLD 的
 * 「墨水」像素覆盖为黑色，从而透出 PDF 线条/图像。target 与 src 可为不同坐标系：
 * (tcx,tcy) 为目标圆中心，(scx,scy) 为源 canvas 上与之对应的中心。
 * srcScale = 源 canvas 每 1 个目标像素对应的源像素数（默认 1，即两者同缩放）。
 * skipBorder = true 时跳过外圈描边（导出时描边改用 PDF 矢量绘制，避免位图糊边）。 */
function drawInkMaskedCircle(targetCtx, srcCanvas, tcx, tcy, r, fillColor, borderColor, scx, scy, srcScale = 1, skipBorder = false) {
  targetCtx.beginPath();
  targetCtx.arc(tcx, tcy, r, 0, Math.PI * 2);
  targetCtx.fillStyle = fillColor;
  targetCtx.fill();
  const sw = srcCanvas.width,
    sh = srcCanvas.height;
  const rs = r * srcScale;
  const sx0 = Math.max(0, Math.floor(scx - rs)),
    sy0 = Math.max(0, Math.floor(scy - rs));
  const sx1 = Math.min(sw, Math.ceil(scx + rs)),
    sy1 = Math.min(sh, Math.ceil(scy + rs));
  if (sx1 > sx0 && sy1 > sy0) {
    const x0 = Math.floor(tcx - r),
      y0 = Math.floor(tcy - r),
      x1 = Math.ceil(tcx + r),
      y1 = Math.ceil(tcy + r);
    const img = srcCanvas.getContext('2d').getImageData(sx0, sy0, sx1 - sx0, sy1 - sy0).data;
    targetCtx.fillStyle = '#000000';
    for (let ty = y0; ty < y1; ty++) {
      const sy = Math.floor(scy + (ty - tcy) * srcScale);
      if (sy < sy0 || sy >= sy1) continue;
      for (let tx = x0; tx < x1; tx++) {
        const dx = tx - tcx,
          dy = ty - tcy;
        if (dx * dx + dy * dy > r * r) continue;
        const sx = Math.floor(scx + (tx - tcx) * srcScale);
        if (sx < sx0 || sx >= sx1) continue;
        const i = ((sy - sy0) * (sx1 - sx0) + (sx - sx0)) * 4;
        const L = 0.299 * img[i] + 0.587 * img[i + 1] + 0.114 * img[i + 2];
        if (L < INK_THRESHOLD) targetCtx.fillRect(tx, ty, 1, 1);
      }
    }
  }
  if (skipBorder) return;
  /* 外圈描边（最后画、始终不透明，保证透明气泡下边框仍可见） */
  targetCtx.globalAlpha = 1;
  const bw = Math.max(1.5, r * 0.12);
  targetCtx.beginPath();
  targetCtx.arc(tcx, tcy, Math.max(0, r - bw / 2), 0, Math.PI * 2);
  targetCtx.strokeStyle = borderColor;
  targetCtx.lineWidth = bw;
  targetCtx.stroke();
}
function drawBubbleBackgrounds() {
  const bg = $('#bubbleBgCanvas');
  if (!bg || !bg.width) return;
  const pdf = $('#pdfCanvas');
  if (!pdf.width) return;
  const ctx = bg.getContext('2d');
  ctx.clearRect(0, 0, bg.width, bg.height);
  state.bubbles.forEach((b) => {
    const c = pctToPx(b);
    const r = bubbleSizePx(b) / 2;
    const op = bubbleOpacity(b);
    ctx.globalAlpha = op;
    drawInkMaskedCircle(ctx, pdf, c.x, c.y, r, bubbleColor(b), bubbleBorderColor(b), c.x, c.y);
  });
  ctx.globalAlpha = 1;
}
function drawOverlay() {
  const ov = $('#overlayCanvas');
  const ctx = ov.getContext('2d');
  ctx.clearRect(0, 0, ov.width, ov.height);
  state.anns.forEach((a, i) => {
    drawAnn(ctx, a);
    if (i === state.selectedAnnIndex) drawAnnSelection(ctx, a);
  });
  if (state.drawing) drawAnn(ctx, state.drawing);
  if (!state.drawing) drawHandles(ctx);
}
/* ---------- 调整手柄（气泡旋转/缩放 + 标注缩放） ---------- */
/* 当前选中对象的所有手柄 */
function getHandles() {
  const hs = [];
  const sb = state.bubbles.find((b) => b.id === state.selectedBubbleId);
  if (sb) {
    const c = pctToPx(sb);
    const r = bubbleSizePx(sb) / 2;
    const ang = (bubbleAngle(sb) * Math.PI) / 180;
    /* 旋转手柄：沿箭头方向、圆外一点 */
    hs.push({
      kind: 'bubble-rotate',
      bubble: sb,
      x: c.x + Math.sin(ang) * (r + 20),
      y: c.y - Math.cos(ang) * (r + 20),
    });
    /* 大小手柄：右下 45° 圆外一点 */
    const d = (r + 16) * Math.SQRT1_2;
    hs.push({ kind: 'bubble-size', bubble: sb, x: c.x + d, y: c.y + d });
  }
  if (state.selectedAnnIndex !== null && state.anns[state.selectedAnnIndex]) {
    const a = state.anns[state.selectedAnnIndex],
      idx = state.selectedAnnIndex;
    hs.push(...getAnnHandles(a, idx));
  }
  return hs;
}
/* 标注手柄 */
function getAnnHandles(a, idx) {
  const hs = [];
  if (['rect', 'circle', 'highlight', 'underline'].includes(a.type)) {
    const p1 = annP1(a),
      p2 = annP2(a);
    const x1 = Math.min(p1.x, p2.x),
      y1 = Math.min(p1.y, p2.y),
      x2 = Math.max(p1.x, p2.x),
      y2 = Math.max(p1.y, p2.y);
    hs.push({ kind: 'ann-corner', corner: 'nw', ann: a, idx, x: x1, y: y1 });
    hs.push({ kind: 'ann-corner', corner: 'ne', ann: a, idx, x: x2, y: y1 });
    hs.push({ kind: 'ann-corner', corner: 'sw', ann: a, idx, x: x1, y: y2 });
    hs.push({ kind: 'ann-corner', corner: 'se', ann: a, idx, x: x2, y: y2 });
  } else if (a.type === 'arrow' || a.type === 'line') {
    const p1 = annP1(a),
      p2 = annP2(a);
    hs.push({ kind: 'ann-end', end: 1, ann: a, idx, x: p1.x, y: p1.y });
    hs.push({ kind: 'ann-end', end: 2, ann: a, idx, x: p2.x, y: p2.y });
  } else if (a.type === 'draw') {
    const b = annBBox(a);
    if (b) {
      hs.push({ kind: 'draw-scale', corner: 'nw', ann: a, idx, x: b.x, y: b.y });
      hs.push({ kind: 'draw-scale', corner: 'ne', ann: a, idx, x: b.x + b.w, y: b.y });
      hs.push({ kind: 'draw-scale', corner: 'sw', ann: a, idx, x: b.x, y: b.y + b.h });
      hs.push({ kind: 'draw-scale', corner: 'se', ann: a, idx, x: b.x + b.w, y: b.y + b.h });
    }
  } else if (a.type === 'text') {
    const p = annP1(a);
    const fs = a.sizePct !== undefined ? (a.sizePct / 100) * state.pageInfo.w : 14;
    hs.push({ kind: 'text-size', ann: a, idx, x: p.x, y: p.y + fs });
  }
  return hs;
}
function drawHandles(ctx) {
  getHandles().forEach((h) => {
    ctx.save();
    if (h.kind === 'bubble-rotate') {
      ctx.beginPath();
      ctx.arc(h.x, h.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#f5a623';
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('↻', h.x, h.y + 0.5);
    } else {
      const s = 5;
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#f5a623';
      ctx.lineWidth = 2;
      ctx.fillRect(h.x - s, h.y - s, s * 2, s * 2);
      ctx.strokeRect(h.x - s, h.y - s, s * 2, s * 2);
    }
    ctx.restore();
  });
}
function hitHandle(p) {
  const hs = getHandles();
  for (let i = hs.length - 1; i >= 0; i--) {
    if (Math.hypot(p.x - hs[i].x, p.y - hs[i].y) <= 9) return hs[i];
  }
  return null;
}
function applyHandleDrag(h, p) {
  if (h.kind === 'bubble-rotate') {
    const c = pctToPx(h.bubble);
    const ang = (Math.atan2(p.x - c.x, -(p.y - c.y)) * 180) / Math.PI;
    h.bubble.angle = +ang.toFixed(1);
    h.bubble.dir = nearestDir(ang);
  } else if (h.kind === 'bubble-size') {
    const c = pctToPx(h.bubble);
    const d = Math.max(10, Math.hypot(p.x - c.x, p.y - c.y) * 2);
    h.bubble.size = +((d / state.pageInfo.w) * 100).toFixed(2);
  } else {
    resizeAnn(h, p);
  }
}
function resizeAnn(h, p) {
  const a = h.ann,
    W = state.pageInfo.w,
    H = state.pageInfo.h;
  const toPctXY = (x, y) => ({ x: +((x / W) * 100).toFixed(2), y: +((y / H) * 100).toFixed(2) });
  if (h.kind === 'ann-end') {
    const q = toPctXY(p.x, p.y);
    if (h.end === 1) {
      a.x1Pct = q.x;
      a.y1Pct = q.y;
    } else {
      a.x2Pct = q.x;
      a.y2Pct = q.y;
    }
    return;
  }
  if (h.kind === 'ann-corner') {
    const p1 = annP1(a),
      p2 = annP2(a);
    let x1 = Math.min(p1.x, p2.x),
      y1 = Math.min(p1.y, p2.y),
      x2 = Math.max(p1.x, p2.x),
      y2 = Math.max(p1.y, p2.y);
    if (h.corner === 'nw') {
      x1 = p.x;
      y1 = p.y;
    } else if (h.corner === 'ne') {
      x2 = p.x;
      y1 = p.y;
    } else if (h.corner === 'sw') {
      x1 = p.x;
      y2 = p.y;
    } else {
      x2 = p.x;
      y2 = p.y;
    }
    if (x2 - x1 < 6) {
      if (h.corner.indexOf('e') >= 0) x2 = x1 + 6;
      else x1 = x2 - 6;
    }
    if (y2 - y1 < 6) {
      if (h.corner.indexOf('s') >= 0) y2 = y1 + 6;
      else y1 = y2 - 6;
    }
    const q1 = toPctXY(x1, y1),
      q2 = toPctXY(x2, y2);
    a.x1Pct = q1.x;
    a.y1Pct = q1.y;
    a.x2Pct = q2.x;
    a.y2Pct = q2.y;
    return;
  }
  if (h.kind === 'draw-scale') {
    const b = annBBox(a);
    if (!b || !(a.ptsPct && a.ptsPct.length)) return;
    const ow = b.w || 1,
      oh = b.h || 1;
    let x1 = b.x,
      y1 = b.y,
      x2 = b.x + b.w,
      y2 = b.y + b.h;
    if (h.corner === 'nw') {
      x1 = p.x;
      y1 = p.y;
    } else if (h.corner === 'ne') {
      x2 = p.x;
      y1 = p.y;
    } else if (h.corner === 'sw') {
      x1 = p.x;
      y2 = p.y;
    } else {
      x2 = p.x;
      y2 = p.y;
    }
    const nw = Math.max(2, x2 - x1),
      nh = Math.max(2, y2 - y1);
    const sx = nw / ow,
      sy = nh / oh;
    a.ptsPct = a.ptsPct.map((q) => {
      const px = (q.x / 100) * W,
        py = (q.y / 100) * H;
      return toPctXY(x1 + (px - b.x) * sx, y1 + (py - b.y) * sy);
    });
    return;
  }
  if (h.kind === 'text-size') {
    const p0 = annP1(a);
    const fs = Math.max(8, p.y - p0.y);
    a.sizePct = +((fs / W) * 100).toFixed(2);
  }
}
/* 坐标兼容：已保存的标注用 *Pct（百分比），拖拽中的 drawing 只有像素 x1/y1/x2/y2。
 * 两者都要能绘制，否则拖拽过程中预览画不出来（NaN）。 */
function annP1(o) {
  return o.x1Pct !== undefined
    ? pctToPx({ x: o.x1Pct, y: o.y1Pct })
    : o.xPct !== undefined
      ? pctToPx({ x: o.xPct, y: o.yPct })
      : { x: o.x1, y: o.y1 };
}
function annP2(o) {
  return o.x2Pct !== undefined ? pctToPx({ x: o.x2Pct, y: o.y2Pct }) : { x: o.x2, y: o.y2 };
}
function drawAnn(ctx, a) {
  ctx.save();
  ctx.strokeStyle = a.color || '#e74c3c';
  ctx.fillStyle = a.color || '#e74c3c';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  const P1 = annP1,
    P2 = annP2;
  if (a.type === 'arrow') {
    const p1 = P1(a),
      p2 = P2(a);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    ctx.beginPath();
    ctx.moveTo(p2.x, p2.y);
    ctx.lineTo(p2.x - 12 * Math.cos(ang - 0.4), p2.y - 12 * Math.sin(ang - 0.4));
    ctx.lineTo(p2.x - 12 * Math.cos(ang + 0.4), p2.y - 12 * Math.sin(ang + 0.4));
    ctx.closePath();
    ctx.fill();
  } else if (a.type === 'line') {
    const p1 = P1(a),
      p2 = P2(a);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  } else if (a.type === 'rect') {
    const p1 = P1(a),
      p2 = P2(a);
    ctx.strokeRect(p1.x, p1.y, Math.abs(p2.x - p1.x), Math.abs(p2.y - p1.y));
  } else if (a.type === 'circle') {
    const p1 = P1(a),
      p2 = P2(a);
    const cx = (p1.x + p2.x) / 2,
      cy = (p1.y + p2.y) / 2,
      rx = Math.abs(p2.x - p1.x) / 2,
      ry = Math.abs(p2.y - p1.y) / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (a.type === 'draw') {
    const pts = a.ptsPct && a.ptsPct.length ? a.ptsPct.map((q) => pctToPx(q)) : a.pts || [];
    if (!pts.length) return;
    ctx.beginPath();
    pts.forEach((p, i) => {
      i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
    });
    ctx.stroke();
  } else if (a.type === 'highlight') {
    const p1 = P1(a),
      p2 = P2(a);
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#ffe066';
    ctx.fillRect(p1.x, p1.y, Math.abs(p2.x - p1.x), Math.abs(p2.y - p1.y));
  } else if (a.type === 'underline') {
    const p1 = P1(a),
      p2 = P2(a);
    ctx.beginPath();
    ctx.moveTo(p1.x, p2.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#e74c3c';
    ctx.stroke();
  } else if (a.type === 'text') {
    const p = annP1(a);
    ctx.globalAlpha = 1;
    ctx.fillStyle = a.color || '#1f2937';
    const fs = a.sizePct !== undefined ? (a.sizePct / 100) * state.pageInfo.w : 14;
    ctx.font = fs + 'px Segoe UI, PingFang SC, Microsoft YaHei';
    ctx.fillText(a.text, p.x, p.y);
  }
  ctx.restore();
}

/* ---------- 标注选中 / 删除 ---------- */
/* 标注包围盒（用于选中高亮框） */
function annBBox(a) {
  if (a.type === 'text') {
    const p = annP1(a);
    const fs = a.sizePct !== undefined ? (a.sizePct / 100) * state.pageInfo.w : 14;
    return {
      x: p.x - 4,
      y: p.y - fs * 1.1,
      w: a.text ? a.text.length * fs * 0.6 + 8 : 44,
      h: fs * 1.2,
    };
  }
  if (a.type === 'draw') {
    const pts = a.ptsPct && a.ptsPct.length ? a.ptsPct.map((q) => pctToPx(q)) : a.pts || [];
    if (!pts.length) return null;
    let x1 = 1e9,
      y1 = 1e9,
      x2 = -1e9,
      y2 = -1e9;
    pts.forEach((q) => {
      x1 = Math.min(x1, q.x);
      y1 = Math.min(y1, q.y);
      x2 = Math.max(x2, q.x);
      y2 = Math.max(y2, q.y);
    });
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }
  const p1 = annP1(a),
    p2 = annP2(a);
  return {
    x: Math.min(p1.x, p2.x),
    y: Math.min(p1.y, p2.y),
    w: Math.abs(p2.x - p1.x),
    h: Math.abs(p2.y - p1.y),
  };
}
/* 选中高亮：橙色虚线框 */
function drawAnnSelection(ctx, a) {
  const b = annBBox(a);
  if (!b) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,150,0,.95)';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(b.x - 7, b.y - 7, b.w + 14, b.h + 14);
  ctx.restore();
}
function distToSeg(p, a, b) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
/* 点是否命中标注（容差 8px） */
function annHitTest(a, p) {
  const T = 8;
  if (a.type === 'rect' || a.type === 'highlight') {
    const p1 = annP1(a),
      p2 = annP2(a);
    const x1 = Math.min(p1.x, p2.x) - T,
      x2 = Math.max(p1.x, p2.x) + T,
      y1 = Math.min(p1.y, p2.y) - T,
      y2 = Math.max(p1.y, p2.y) + T;
    return p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2;
  }
  if (a.type === 'circle') {
    const p1 = annP1(a),
      p2 = annP2(a);
    const cx = (p1.x + p2.x) / 2,
      cy = (p1.y + p2.y) / 2;
    const rx = Math.abs(p2.x - p1.x) / 2 + T,
      ry = Math.abs(p2.y - p1.y) / 2 + T;
    const dx = (p.x - cx) / rx,
      dy = (p.y - cy) / ry;
    return dx * dx + dy * dy <= 1.15;
  }
  if (a.type === 'arrow' || a.type === 'line' || a.type === 'underline') {
    return distToSeg(p, annP1(a), annP2(a)) < T;
  }
  if (a.type === 'draw') {
    const pts = a.ptsPct && a.ptsPct.length ? a.ptsPct.map((q) => pctToPx(q)) : a.pts || [];
    if (!pts.length) return false;
    for (let i = 1; i < pts.length; i++) {
      if (distToSeg(p, pts[i - 1], pts[i]) < T) return true;
    }
    return Math.hypot(p.x - pts[0].x, p.y - pts[0].y) < T;
  }
  if (a.type === 'text') {
    const b = annBBox(a);
    return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
  }
  return false;
}
function hitAnn(p) {
  for (let i = state.anns.length - 1; i >= 0; i--) {
    if (annHitTest(state.anns[i], p)) return i;
  }
  return null;
}
function deleteSelectedAnn() {
  if (state.selectedAnnIndex === null || state.selectedAnnIndex >= state.anns.length) return;
  pushHistory();
  state.anns.splice(state.selectedAnnIndex, 1);
  state.selectedAnnIndex = null;
  redraw();
  renderAnnList();
  Toast('已删除标注');
}
function finishText(text) {
  const d = state.drawing;
  if (!d) return;
  const a = {
    type: 'text',
    xPct: toPct({ x: d.x1, y: d.y1 }).x,
    yPct: toPct({ x: d.x1, y: d.y1 }).y,
    text,
    color: state.color,
  };
  pushHistory();
  state.anns.push(a);
  state.drawing = null;
  redraw();
  renderAnnList();
}

/* ---------- 右键菜单 ---------- */
let ctxTarget = null;
function onStageContextMenu(ev) {
  ev.preventDefault();
  const p = eventToStage(ev);
  const b = hitBubble(p);
  ctxTarget = { point: p, bubble: b };
  openCtxMenu(ev, { onBubble: !!b });
}
function openCtxMenu(ev, opt) {
  const m = $('#ctxMenu');
  m.hidden = false;
  m.style.left = ev.clientX + 'px';
  m.style.top = ev.clientY + 'px';
  m.dataset.onBubble = opt.onBubble ? '1' : '0';
}
async function onCtxMenuClick(ev) {
  const act = ev.target.dataset.act;
  const m = $('#ctxMenu');
  m.hidden = true;
  const t = ctxTarget;
  if (!t) return;
  if (act === 'addBubble') {
    addBubble(t.point);
  } else if (act === 'delBubble') {
    if (t.bubble) deleteBubble(t.bubble.id);
  } else if (act === 'editDir') {
    if (t.bubble) {
      selectBubble(t.bubble.id);
      Toast('按 WASD 或方向键调整箭头');
      state._dirBubble = t.bubble;
    }
  } else if (act === 'editNum') {
    if (t.bubble) editBubbleNumber(t.bubble);
  } else if (act === 'editOpacity') {
    if (t.bubble) editBubbleOpacity(t.bubble);
  } else if (act === 'editFill') {
    if (t.bubble) editBubbleFillColor(t.bubble);
  } else if (act === 'editBorder') {
    if (t.bubble) editBubbleBorderColor(t.bubble);
  }
}

/* ---------- 键盘 ---------- */
/* 方向调整：WASD 或上下左右方向键（兼容大写），按气泡箭头指向调整。
 * 注意 KEY_DIR 的键全部小写（ev.key 经 toLowerCase 后查询）。 */
const KEY_DIR = {
  w: 'up',
  a: 'left',
  s: 'down',
  d: 'right',
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
};
const DIR_LABEL = { up: '上', left: '左', down: '下', right: '右' };
const DIR_ANGLE = { up: 0, right: 90, down: 180, left: 270 };
/* 平移 PDF 视图：滚动 canvasScroll。step 按当前视口宽度比例，缩放后平移量随之自适应 */
function panCanvas(dir) {
  const sc = $('#canvasScroll');
  const step = Math.max(30, Math.round(state.pageInfo.w * 0.005));
  if (dir === 'left') sc.scrollLeft -= step;
  else if (dir === 'right') sc.scrollLeft += step;
  else if (dir === 'up') sc.scrollTop -= step;
  else if (dir === 'down') sc.scrollTop += step;
}
function onKeyDown(ev) {
  if (['INPUT', 'TEXTAREA'].includes(ev.target.tagName)) return;
  if (ev.ctrlKey && ev.key === 'z') {
    ev.preventDefault();
    undo();
    return;
  }
  if (ev.key === 'Escape') {
    state.selectedBubbleId = null;
    state._dirBubble = null;
    state.selectedAnnIndex = null;
    state.drawing = null;
    redraw();
    renderAnnList();
    return;
  }
  /* Delete/Backspace：删除选中的标注 */
  if (ev.key === 'Delete' || ev.key === 'Backspace') {
    if (state.selectedAnnIndex !== null) {
      ev.preventDefault();
      deleteSelectedAnn();
      return;
    }
  }
  const dir = KEY_DIR[ev.key.toLowerCase()];
  /* 方向调整优先于工具快捷键（工具 map 里 a=箭头/d=手绘，若后检查会拦截方向键）：
   * 两种入口：右键菜单进入的编辑模式（_dirBubble），或当前选中了气泡直接按键 */
  if (dir) {
    const target = state._dirBubble || state.bubbles.find((b) => b.id === state.selectedBubbleId);
    if (target) {
      ev.preventDefault();
      changeBubbleAngle(target, DIR_ANGLE[dir]);
      Toast('箭头 → ' + DIR_LABEL[dir]);
      state._dirBubble = null;
      return;
    }
    /* 未选中气泡：WASD/方向键平移 PDF 视图 */
    ev.preventDefault();
    panCanvas(dir);
    return;
  }
  /* 按 o：选中气泡时，箭头指向鼠标当前位置（360° 任意方向） */
  if (ev.key.toLowerCase() === 'o') {
    const b = state.bubbles.find((x) => x.id === state.selectedBubbleId);
    if (b && state._mouse) {
      ev.preventDefault();
      const c = pctToPx(b);
      const ang = (Math.atan2(state._mouse.x - c.x, -(state._mouse.y - c.y)) * 180) / Math.PI;
      changeBubbleAngle(b, ang);
      Toast('箭头指向鼠标 (' + Math.round(((ang % 360) + 360) % 360) + '°)');
      return;
    }
  }
  /* T 键：按住 T + 滚轮 = 调选中气泡透明度；单击 T（无滚轮）在 keyup 时切换文本工具 */
  if (ev.key.toLowerCase() === 't' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    if (!ev.repeat) tKeyScrolled = false;
    tKeyDown = true;
    ev.preventDefault();
    return;
  }
  const map = {
    b: 'bubble',
    t: 'text',
    a: 'arrow',
    r: 'rect',
    c: 'circle',
    l: 'line',
    d: 'draw',
    h: 'highlight',
    u: 'underline',
    v: 'select',
  };
  if (map[ev.key]) return setTool(map[ev.key]);
}

/* ---------- 撤销 ---------- */
function pushHistory() {
  state.history.push(JSON.stringify({ b: state.bubbles, a: state.anns }));
  if (state.history.length > 50) state.history.shift();
}
function undo() {
  if (!state.history.length) return;
  const cur = JSON.parse(state.history.pop());
  /* 同步更新按页存储，保证 undo 后导出/切换页面数据一致 */
  state.bubblesByPage[state.pageNum] = state.bubbles = cur.b;
  state.annByPage[state.pageNum] = state.anns = cur.a;
  redraw();
  renderBubbleList();
  renderAnnList();
  Toast('已撤销');
}

/* ---------- 右侧列表 ---------- */
function renderBubbleList() {
  const ul = $('#bubbleList');
  ul.innerHTML = '';
  if (!state.bubbles.length) {
    ul.innerHTML =
      '<div style="color:#9aa4b1;font-size:12px;text-align:center;padding:18px 0;">当前页暂无气泡</div>';
    return;
  }
  state.bubbles
    .slice()
    .sort((a, b) => a.num - b.num)
    .forEach((b) => {
      const li = document.createElement('li');
      li.className = 'bubble-item';
      const sz = b.size !== undefined ? b.size : DEFAULT_BUBBLE_SIZE_PCT;
      const col = bubbleColor(b);
      const ccol = complementColor(col);
      const borderCol = bubbleBorderColor(b);
      const op = Math.round((1 - bubbleOpacity(b)) * 100);
      li.innerHTML = `<span class="badge" style="background:${col};color:${ccol}">${b.num}</span><input class="color-input" type="color" value="${col}" title="填充色"><input class="border-input" type="color" value="${borderCol}" title="边框/箭头轮廓色"><span class="meta">大小:<input class="size-input" type="number" value="${sz}" min="0.1" max="60" step="0.1">% 角度:<input class="angle-input" type="number" value="${Math.round(((bubbleAngle(b) % 360) + 360) % 360)}" min="0" max="360" step="1">° 透明:<input class="opacity-input" type="number" value="${op}" min="0" max="100" step="1">%</span><span class="act"><button class="icon-btn" title="定位">◎</button><button class="icon-btn" title="删除">✕</button></span>`;
      const ci = li.querySelector('.color-input');
      ci.addEventListener('mousedown', (ev) => ev.stopPropagation());
      ci.addEventListener('click', (ev) => ev.stopPropagation());
      ci.addEventListener('change', (ev) => changeBubbleColor(b, ev.target.value));
      const bi = li.querySelector('.border-input');
      bi.addEventListener('mousedown', (ev) => ev.stopPropagation());
      bi.addEventListener('click', (ev) => ev.stopPropagation());
      bi.addEventListener('change', (ev) => changeBubbleBorderColor(b, ev.target.value));
      const si = li.querySelector('.size-input');
      si.addEventListener('mousedown', (ev) => ev.stopPropagation());
      si.addEventListener('click', (ev) => ev.stopPropagation());
      si.addEventListener('change', (ev) => {
        const v = +ev.target.value;
        if (!isNaN(v) && v > 0) changeBubbleSize(b, v);
      });
      const ai = li.querySelector('.angle-input');
      ai.addEventListener('mousedown', (ev) => ev.stopPropagation());
      ai.addEventListener('click', (ev) => ev.stopPropagation());
      ai.addEventListener('change', (ev) => {
        const v = +ev.target.value;
        if (!isNaN(v)) changeBubbleAngle(b, ((v % 360) + 360) % 360);
      });
      const oi = li.querySelector('.opacity-input');
      oi.addEventListener('mousedown', (ev) => ev.stopPropagation());
      oi.addEventListener('click', (ev) => ev.stopPropagation());
      oi.addEventListener('change', (ev) => {
        const v = +ev.target.value;
        if (!isNaN(v)) changeBubbleOpacity(b, v / 100);
      });
      li.querySelector('.icon-btn:nth-child(1)').addEventListener('click', () => {
        selectBubble(b.id);
        const c = pctToPx(b);
        $('#canvasScroll').scrollTo({ left: c.x - 200, top: c.y - 200, behavior: 'smooth' });
      });
      li.querySelector('.icon-btn:nth-child(2)').addEventListener('click', () =>
        deleteBubble(b.id)
      );
      ul.appendChild(li);
    });
}
function renderAnnList() {
  const ul = $('#annList');
  ul.innerHTML = '';
  if (state.selectedAnnIndex !== null && state.selectedAnnIndex >= state.anns.length)
    state.selectedAnnIndex = null;
  if (!state.anns.length) {
    ul.innerHTML =
      '<div style="color:#9aa4b1;font-size:12px;text-align:center;padding:18px 0;">当前页暂无标注</div>';
    return;
  }
  state.anns.forEach((a, i) => {
    const li = document.createElement('li');
    li.className = 'ann-item' + (state.selectedAnnIndex === i ? ' selected' : '');
    const name =
      {
        text: '文本',
        arrow: '箭头',
        line: '直线',
        rect: '矩形',
        circle: '圆',
        draw: '手绘',
        highlight: '高亮',
        underline: '下划线',
      }[a.type] || a.type;
    li.innerHTML = `<span class="swatch" style="background:${a.color || '#e74c3c'}"></span><span class="meta" style="flex:1;color:#374151;font-size:12px">${name}${a.text ? ': ' + a.text : ''}</span><button class="icon-btn" title="删除">✕</button>`;
    li.addEventListener('click', () => {
      state.selectedBubbleId = null;
      state._dirBubble = null;
      state.selectedAnnIndex = i;
      redraw();
      renderAnnList();
    });
    li.querySelector('.icon-btn').addEventListener('click', (ev) => {
      ev.stopPropagation();
      state.anns.splice(i, 1);
      if (state.selectedAnnIndex === i) state.selectedAnnIndex = null;
      else if (state.selectedAnnIndex !== null && state.selectedAnnIndex > i)
        state.selectedAnnIndex--;
      pushHistory();
      redraw();
      renderAnnList();
    });
    ul.appendChild(li);
  });
}

/* ---------- 导入/导出 JSON ---------- */
function exportJSON() {
  const data = {
    version: 1,
    fileName: state.fileName,
    bubblesByPage: state.bubblesByPage,
    annByPage: state.annByPage,
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (state.fileName || 'bubble') + '_标注配置.json';
  a.click();
  Toast('配置已导出');
}
function importJSON() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'application/json';
  inp.onchange = async () => {
    try {
      const d = JSON.parse(await inp.files[0].text());
      if (!d.bubblesByPage) return Toast('无效的配置文件');
      state.bubblesByPage = d.bubblesByPage;
      state.annByPage = d.annByPage || {};
      for (let i = 1; i <= state.pageCount; i++) {
        if (!state.bubblesByPage[i]) state.bubblesByPage[i] = [];
        if (!state.annByPage[i]) state.annByPage[i] = [];
      }
      syncPageData();
      redraw();
      renderBubbleList();
      renderAnnList();
      Toast('配置已导入');
    } catch (e) {
      Toast('导入失败：' + e.message);
    }
  };
  inp.click();
}

/* ---------- 导出带气泡+标注的 PDF（pdf-lib 烧录） ---------- */
async function exportAnnotatedPDF() {
  if (!state.pdfDoc) return Toast('请先加载 PDF');
  if (!window.PDFLib) return Toast('pdf-lib 库未加载，请检查网络后刷新页面');
  Toast('正在生成 PDF…');
  try {
    const { PDFDocument, StandardFonts, rgb } = PDFLib;
    const pdfDoc = await PDFDocument.load(state.pdfBytes);
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const pages = pdfDoc.getPages();
    for (let i = 0; i < pages.length; i++) {
      const pg = pages[i];
      const idx = i + 1;
      const pw = pg.getWidth(),
        ph = pg.getHeight();
      const bubs = state.bubblesByPage[idx] || [];
      /* 有气泡时，用 pdf.js 把该页渲染到离屏 canvas，用于逐像素检测气泡下方的线条/图像 */
      let inkCanvas = null,
        pageScale = 1;
      if (bubs.length) {
        const jsPage = await state.pdfDoc.getPage(idx);
        pageScale = Math.min(1.5, 2400 / Math.max(pw, ph));
        const vp = jsPage.getViewport({ scale: pageScale });
        inkCanvas = document.createElement('canvas');
        inkCanvas.width = vp.width;
        inkCanvas.height = vp.height;
        await jsPage.render({ canvasContext: inkCanvas.getContext('2d'), viewport: vp }).promise;
      }
      /* 气泡：画一个「墨水遮罩」圆形贴图（压线处黑色）+ 互补色数字 + 气泡色箭头 */
      for (const b of bubs) {
        const cx = (b.x / 100) * pw,
          cy = ph - (b.y / 100) * ph;
        const ang =
          b.angle !== undefined
            ? b.angle
            : { up: 0, right: 90, down: 180, left: 270 }[b.dir || 'up'];
        const rad = (((b.size !== undefined ? b.size : DEFAULT_BUBBLE_SIZE_PCT) / 100) * pw) / 2;
        const col = bubbleColor(b);
        const cc = hexToRgb(col);
        const colRgb = rgb(cc[0], cc[1], cc[2]);
        const ccp = hexToRgb(complementColor(col));
        const compRgb = rgb(ccp[0], ccp[1], ccp[2]);
        const bcc = hexToRgb(bubbleBorderColor(b));
        const borderRgb = rgb(bcc[0], bcc[1], bcc[2]);
        if (inkCanvas) {
          /* 气泡底色 + 墨水遮罩（压线变黑）用高分辨率位图，避免低分辨率导致的锯齿/糊边；
           * 外圈描边不在这里画（skipBorder），改用下方矢量 drawCircle，保证轮廓清晰 */
          const inkScale = 3; /* 约 216 DPI，远高于旧 pageScale（≤1.5≈108 DPI，大图更低） */
          const pad = 2; /* 位图边距，防止抗锯齿/圆边被画布边缘裁切 */
          const pr = rad * inkScale;
          const d = Math.max(8, Math.ceil(pr * 2) + pad * 2);
          const pngCnv = document.createElement('canvas');
          pngCnv.width = pngCnv.height = d;
          const pctx = pngCnv.getContext('2d');
          const center = d / 2;
          const px0 = (b.x / 100) * pw * pageScale,
            py0 = (b.y / 100) * ph * pageScale;
          pctx.globalAlpha = bubbleOpacity(b);
          drawInkMaskedCircle(pctx, inkCanvas, center, center, pr, col, bubbleBorderColor(b), px0, py0, pageScale / inkScale, true);
          pctx.globalAlpha = 1;
          const blob = await new Promise((res) => pngCnv.toBlob(res, 'image/png'));
          if (blob) {
            const img = await pdfDoc.embedPng(new Uint8Array(await blob.arrayBuffer()));
            const w = d / inkScale;
            pg.drawImage(img, { x: cx - w / 2, y: cy - w / 2, width: w, height: w });
          }
        } else {
          pg.drawCircle({ x: cx, y: cy, size: rad, color: colRgb, opacity: bubbleOpacity(b) });
        }
        /* 外圈描边：矢量绘制（清晰不糊，且与预览的边框颜色一致） */
        pg.drawCircle({
          x: cx,
          y: cy,
          size: rad,
          borderColor: borderRgb,
          borderWidth: Math.max(1.2, rad * 0.12),
        });
        pg.drawText(String(b.num), {
          x: cx - rad * 0.3,
          y: cy - rad * 0.36,
          size: Math.max(6, rad * 0.82),
          font,
          color: compRgb,
        });
        drawArrow(pg, cx, cy, ang, rad, colRgb, borderRgb, bubbleOpacity(b));
      }
      /* 标注 */
      (state.annByPage[idx] || []).forEach((a) => drawAnnOnPdf(pg, a, pw, ph, font));
    }
    const bytes = await pdfDoc.save();
    const blob = new Blob([bytes], { type: 'application/pdf' });
    /* 询问是否覆盖原文件：确定=导出为原文件名（覆盖），取消=另存为「_已标注」新文件 */
    const overwrite = confirm(
      '是否覆盖原文件？\n「确定」导出为原文件名（覆盖原文件）\n「取消」另存为「_已标注」新文件'
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = overwrite
      ? (state.fileName || 'bubble') + '.pdf'
      : (state.fileName || 'bubble') + '_已标注.pdf';
    a.click();
    Toast(overwrite ? 'PDF 已导出（已覆盖原文件）' : 'PDF 已导出');
  } catch (err) {
    console.error(err);
    Toast('导出失败：' + err.message);
  }
}
function drawArrow(pg, cx, cy, angle, rad, color, borderColor, fillOpacity) {
  /* angle 为屏幕角度（度，0=上、顺时针）。箭头与预览层一致：
   * 仅一个贴着气泡外圈、顶点朝外的三角形（无「指向轴」杆）。 */
  const a = (angle * Math.PI) / 180;
  const al = Math.max(4, rad * 0.7); /* 箭头头长度：顶点到气泡外圈的距离 */
  const aw = Math.max(3, rad * 0.4); /* 箭头头底边半宽 */
  const fo = fillOpacity === undefined ? 1 : fillOpacity;
  /* 屏幕方向（y 向下）d=(sin a, -cos a)；转 PDF（y 向上）后：
   * 顶点 = 圆心 + d*(rad+al)，底边中点 = 圆心 + d*rad，
   * 底边两端沿垂直方向 p=(cos a, sin a) 偏移 ±aw。 */
  const vx = cx + Math.sin(a) * (rad + al),
    vy = cy + Math.cos(a) * (rad + al);
  const bx = cx + Math.sin(a) * rad,
    by = cy + Math.cos(a) * rad;
  const w1 = { x: bx - Math.cos(a) * aw, y: by + Math.sin(a) * aw };
  const w2 = { x: bx + Math.cos(a) * aw, y: by - Math.sin(a) * aw };
  /* 填充三角形 + 轮廓描边。pdf-lib 1.17.1 无 drawPolygon，用 drawSvgPath；
   * 它内部会对 SVG path 做 scale(1,-1)（y 翻转），故 y 取负抵消后落在原坐标。 */
  pg.drawSvgPath(`M ${vx} ${-vy} L ${w1.x} ${-w1.y} L ${w2.x} ${-w2.y} Z`, {
    color,
    borderColor,
    borderWidth: 0.8,
    opacity: fo,
    borderOpacity: 1,
  });
}
function hexToRgb(h) {
  const n = parseInt(h.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function rgbToHex(r, g, b) {
  const c = (v) =>
    Math.round(Math.max(0, Math.min(255, v)))
      .toString(16)
      .padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}
/* 互补色：RGB 各通道取反（255-c），用于气泡中央数字，保证与气泡颜色形成强对比 */
function complementColor(hex) {
  const c = hexToRgb(hex);
  return rgbToHex(255 - c[0] * 255, 255 - c[1] * 255, 255 - c[2] * 255);
}
function bubbleColor(b) {
  return (b && b.color) || DEFAULT_BUBBLE_COLOR;
}
function bubbleOpacity(b) {
  return b && b.opacity !== undefined ? b.opacity : 0;
} /* 默认 0=背景完全透明，仅显示数字/边框/箭头 */
function bubbleBorderColor(b) {
  return (b && b.borderColor) || GOLD_BORDER_COLOR;
}
function drawAnnOnPdf(pg, a, pw, ph, font) {
  const c = hexToRgb(a.color || '#e74c3c');
  const col = PDFLib.rgb(c[0], c[1], c[2]);
  const xy = (q) => ({ x: (q.x / 100) * pw, y: ph - (q.y / 100) * ph });
  if (a.type === 'arrow' || a.type === 'line') {
    const p1 = xy({ x: a.x1Pct, y: a.y1Pct }),
      p2 = xy({ x: a.x2Pct, y: a.y2Pct });
    pg.drawLine({ start: p1, end: p2, color: col, thickness: 1.8 });
    if (a.type === 'arrow') {
      const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      const al = 9;
      pg.drawLine({
        start: p2,
        end: { x: p2.x - 2 * al * Math.cos(ang - 0.4), y: p2.y - 2 * al * Math.sin(ang - 0.4) },
        color: col,
        thickness: 1.8,
      });
      pg.drawLine({
        start: p2,
        end: { x: p2.x - 2 * al * Math.cos(ang + 0.4), y: p2.y - 2 * al * Math.sin(ang + 0.4) },
        color: col,
        thickness: 1.8,
      });
    }
  } else if (a.type === 'rect') {
    const p1 = xy({ x: a.x1Pct, y: a.y1Pct }),
      p2 = xy({ x: a.x2Pct, y: a.y2Pct });
    pg.drawRectangle({
      x: Math.min(p1.x, p2.x),
      y: Math.min(p1.y, p2.y),
      width: Math.abs(p2.x - p1.x),
      height: Math.abs(p2.y - p1.y),
      borderColor: col,
      borderWidth: 1.8,
    });
  } else if (a.type === 'circle') {
    const p1 = xy({ x: a.x1Pct, y: a.y1Pct }),
      p2 = xy({ x: a.x2Pct, y: a.y2Pct });
    const cx = (p1.x + p2.x) / 2,
      cy = (p1.y + p2.y) / 2,
      rx = Math.abs(p2.x - p1.x) / 2,
      ry = Math.abs(p2.y - p1.y) / 2;
    pg.drawEllipse({
      x: cx,
      y: cy,
      width: rx * 2,
      height: ry * 2,
      borderColor: col,
      borderWidth: 1.8,
    });
  } else if (a.type === 'draw' && a.ptsPct && a.ptsPct.length) {
    const pts = a.ptsPct.map((q) => xy(q));
    for (let i = 1; i < pts.length; i++)
      pg.drawLine({ start: pts[i - 1], end: pts[i], color: col, thickness: 1.6 });
  } else if (a.type === 'highlight') {
    const p1 = xy({ x: a.x1Pct, y: a.y1Pct }),
      p2 = xy({ x: a.x2Pct, y: a.y2Pct });
    pg.drawRectangle({
      x: Math.min(p1.x, p2.x),
      y: Math.min(p1.y, p2.y),
      width: Math.abs(p2.x - p1.x),
      height: Math.abs(p2.y - p1.y),
      color: PDFLib.rgb(1, 0.88, 0.4),
      opacity: 0.35,
    });
  } else if (a.type === 'underline') {
    const p1 = xy({ x: a.x1Pct, y: a.y1Pct }),
      p2 = xy({ x: a.x2Pct, y: a.y2Pct });
    pg.drawLine({
      start: { x: Math.min(p1.x, p2.x), y: p2.y },
      end: { x: Math.max(p1.x, p2.x), y: p2.y },
      color: PDFLib.rgb(0.9, 0.3, 0.23),
      thickness: 2.6,
    });
  } else if (a.type === 'text') {
    const p = xy({ x: a.xPct, y: a.yPct });
    const fs = a.sizePct !== undefined ? (a.sizePct / 100) * pw : 11;
    pg.drawText(a.text || '', { x: p.x, y: p.y, size: fs, font, color: col });
  }
}

/* ---------- 新手引导 ---------- */
function startTour() {
  state.tourStep = 0;
  $('#tourMask').hidden = false;
  showTourStep();
}
function showTourStep() {
  const s = TOUR[state.tourStep];
  $('#tourStep').textContent = state.tourStep + 1 + ' / ' + TOUR.length;
  $('#tourTitle').textContent = s.title;
  $('#tourDesc').textContent = s.desc;
  const spot = $('#tourSpot');
  if (s.spot) {
    const el = document.querySelector(s.spot);
    if (el) {
      const r = el.getBoundingClientRect();
      spot.style.left = r.left - 6 + 'px';
      spot.style.top = r.top - 6 + 'px';
      spot.style.width = r.width + 12 + 'px';
      spot.style.height = r.height + 12 + 'px';
      spot.hidden = false;
    } else spot.hidden = true;
  } else spot.hidden = true;
  $('#tourNext').textContent = state.tourStep === TOUR.length - 1 ? '完成' : '下一步';
}
