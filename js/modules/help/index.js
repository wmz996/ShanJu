export const manifest = { id: 'help', title: '用法与边界', order: 99 };

export async function render(root) {
  root.innerHTML = `
    <div class="page-head"><div><p class="eyebrow">说明</p><h1>用法与边界</h1>
      <p class="sub">先看边界，再决定要不要把重要的东西放进来。</p></div></div>
    <div class="stack">
      <div class="card">
        <p class="eyebrow">四条进来的路</p>
        <ol style="margin:8px 0 0;padding-left:20px;line-height:1.9">
          <li>系统分享：在别的应用里选中内容 → 分享 → 山居。手机上的主入口。</li>
          <li>添加页：文字、链接、文件，直接写或选。</li>
          <li>剪贴板：添加页的「从剪贴板」，读一次，不后台轮询。</li>
          <li>导入：设置页导入 ZIP 或 JSON 备份。</li>
        </ol>
      </div>
      <div class="card">
        <p class="eyebrow">安装到桌面</p>
        <p style="margin-top:8px">安卓 Chrome：打开页面 → 右上角 ⋮ → 添加到主屏幕。装好后从分享面板能直接分享进来，断网也能打开。</p>
        <p class="muted" style="font-size:13px;margin-top:8px">iPhone 的 Safari 不支持分享目标，只能复制粘贴或从文件导入。</p>
      </div>
      <div class="card">
        <p class="eyebrow">三条找回去的路</p>
        <p style="margin-top:8px">搜索：记得词或文件名，直接搜，中文两个字也能搜。</p>
        <p>时间：记得大概什么时候，回收件箱按日期翻。</p>
        <p>来源：记得谁发的，搜对方的名字或应用名。</p>
        <p class="muted" style="font-size:13px;margin-top:8px">搜索是兜底，不是唯一入口。这也是为什么收件箱保留时间轴。</p>
      </div>
      <div class="card">
        <p class="eyebrow">明确的边界</p>
        <ul style="margin:8px 0 0;padding-left:20px;line-height:1.9">
          <li>读不到别的应用的屏幕和私有目录。网页应用没有这个权限。</li>
          <li>不认识图里的内容。只有你点「截图取字」时才识别文字。</li>
          <li>不同步、不联网、没有账号。换设备靠导出再导入。</li>
          <li>浏览器可能在空间紧张时清掉数据。装到桌面、申请长期保存、定期导出，三件事都要做。</li>
          <li>分享进来时拿不到发送方的应用名，只能记时间和文件名。</li>
        </ul>
      </div>
      <div class="card">
        <p class="eyebrow">给下一个维护者</p>
        <p style="margin-top:8px">源码、模块规范、数据模型、每个取舍的理由都在仓库的 docs 目录。改之前先读 06 和 09。</p>
        <p class="muted" style="font-size:13px;margin-top:8px">这个应用没有构建步骤，改完文件刷新就能看到。</p>
      </div>
    </div>`;
}
