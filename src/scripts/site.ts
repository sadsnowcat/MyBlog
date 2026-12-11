/**
 * 全站客户端交互入口。
 *
 * 所有行为都挂在 `astro:page-load` 上，这样在 View Transitions 切换页面后
 * 依然会重新绑定；每个 init 内部都做了幂等保护（dataset 标记 / 模块级变量），
 * 所以首次加载与后续导航不会重复绑定。
 */
import { site } from '../config';

const html = document.documentElement;

/**
 * View Transitions 换页时会把 <html> 的属性一起替换掉，
 * 导致上一页加的 .dark 丢失（看起来像"切页后变回浅色"）。
 * 在交换发生前，把当前主题写到即将生效的文档上。
 */
const THEME_COLOR_DARK = '#24273a';
const THEME_COLOR_LIGHT = '#eff1f5';

function syncThemeColorMeta(doc: Document, isDark: boolean) {
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = isDark ? THEME_COLOR_DARK : THEME_COLOR_LIGHT;
}

function syncThemeBeforeSwap() {
  document.addEventListener('astro:before-swap', (event) => {
    const next = (event as unknown as { newDocument?: Document }).newDocument;
    if (!next) return;
    const isDark = document.documentElement.classList.contains('dark');
    next.documentElement.classList.toggle('dark', isDark);
    next.documentElement.dataset.theme = isDark ? 'dark' : 'light';
    syncThemeColorMeta(next, isDark);
  });
}
syncThemeBeforeSwap();

function onPageLoad(fn: () => void) {
  fn();
  document.addEventListener('astro:page-load', fn);
}

/* ------------------------------------------------------------------ 主题 */
function bindThemeToggle() {
  document.querySelectorAll<HTMLButtonElement>('[data-theme-toggle]').forEach((btn) => {
    if (btn.dataset.bound) return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', () => {
      const dark = html.classList.toggle('dark');
      const mode = dark ? 'dark' : 'light';
      html.dataset.theme = mode;
      syncThemeColorMeta(document, dark);
      try {
        localStorage.setItem('theme', mode);
      } catch {
        /* 隐私模式下忽略 */
      }
      // 只在这 300ms 内开启颜色过渡，避免影响其他动画
      html.classList.add('theme-transition');
      window.setTimeout(() => html.classList.remove('theme-transition'), 320);
      document.dispatchEvent(new CustomEvent('theme-change'));
    });
  });
}

/* ------------------------------------------------------------ 移动端菜单 */
function bindMobileMenu() {
  const toggle = document.querySelector<HTMLButtonElement>('[data-menu-toggle]');
  const menu = document.querySelector<HTMLElement>('[data-mobile-menu]');
  if (!toggle || !menu || menu.dataset.bound) return;
  menu.dataset.bound = '1';

  const setOpen = (open: boolean, restoreFocus = false) => {
    menu.classList.toggle('is-open', open);
    menu.inert = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector<HTMLButtonElement>('button[data-menu-close]')?.focus({ preventScroll: true });
    if (restoreFocus) toggle.focus({ preventScroll: true });
  };

  toggle.onclick = () => {
    const open = !menu.classList.contains('is-open');
    setOpen(open, !open);
  };
  menu.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('[data-menu-close], a')) setOpen(false, true);
  });
  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(false, true);
  });
}

function bindMobileToc() {
  const trigger = document.querySelector<HTMLButtonElement>('[data-mobile-toc-open]');
  const drawer = document.querySelector<HTMLDialogElement>('[data-mobile-toc-drawer]');
  if (!trigger || !drawer || drawer.dataset.bound) return;
  drawer.dataset.bound = '1';

  trigger.addEventListener('click', () => {
    if (drawer.open) return;
    drawer.showModal();
    trigger.setAttribute('aria-expanded', 'true');
    const toc = drawer.querySelector<HTMLElement>('[data-toc]');
    const active = toc?.querySelector<HTMLAnchorElement>('[aria-current="location"]');
    if (toc && active) scrollActiveToc(toc, active, 'instant');
  });
  drawer.addEventListener('close', () => trigger.setAttribute('aria-expanded', 'false'));
  drawer.addEventListener('click', (event) => {
    if (event.target === drawer || (event.target instanceof Element && event.target.closest('[data-toc-link]'))) {
      drawer.close();
    }
  });
}

/* --------------------------------------------------------------- 打字机 */
function bindTyping() {
  const el = document.querySelector<HTMLElement>('[data-typing]');
  if (!el || el.dataset.started) return;
  el.dataset.started = '1';

  const target = el.querySelector<HTMLElement>('[data-typing-target]');
  if (!target) return;

  let list: string[] = [];
  try {
    list = JSON.parse(el.dataset.typing ?? '[]');
  } catch {
    return;
  }
  if (!list.length) return;

  const speed = Number(el.dataset.typingSpeed) || 100;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) {
    target.textContent = list[0]!;
    return;
  }

  let index = 0;
  let current = '';
  let deleting = false;

  const tick = () => {
    const full = list[index % list.length]!;
    current = deleting ? full.slice(0, current.length - 1) : full.slice(0, current.length + 1);
    target.textContent = current;

    let delay = deleting ? speed / 2 : speed;
    if (!deleting && current === full) {
      // 只有一句时打完就停，不要反复删了重打
      if (list.length === 1) return;
      deleting = true;
      delay = 1600;
    } else if (deleting && current === '') {
      deleting = false;
      index += 1;
      delay = 400;
    }
    window.setTimeout(tick, delay);
  };

  window.setTimeout(tick, 500);
}

/** 复制文本：优先 Clipboard API，非安全上下文（http 域名）回退到 execCommand */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 继续走回退方案 */
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0';
    document.body.append(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------- 代码块增强 */
function codeCopyIcon(pathData: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', pathData);
  svg.append(path);
  return svg;
}

function bindCodeBlocks() {
  document.querySelectorAll<HTMLPreElement>('.markdown-body pre').forEach((pre) => {
    if (pre.closest('.code-block') || pre.dataset.language === 'mermaid') return;

    const lines = pre.querySelectorAll('code > .line').length;
    const source = pre.textContent ?? '';
    const lineCount = lines || source.replace(/\r?\n$/, '').split(/\r?\n/).length;
    const wrapper = document.createElement('div');
    wrapper.className = 'code-block';
    wrapper.classList.toggle('has-line-numbers', lines >= 2);
    pre.before(wrapper);

    const toolbar = document.createElement('div');
    toolbar.className = 'code-block-toolbar';

    const lang = document.createElement('span');
    lang.className = 'code-language';
    lang.textContent = pre.dataset.language || 'code';
    toolbar.append(lang);

    if (site.post.copyCode) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'code-copy';
      button.setAttribute('aria-label', '复制代码');
      button.title = '复制代码';
      const copyIcon = codeCopyIcon('M9 7h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2ZM3 15V5a2 2 0 0 1 2-2h10');
      const checkIcon = codeCopyIcon('m5 12 4 4L19 6');
      button.append(copyIcon);

      let resetTimer = 0;
      button.addEventListener('click', async () => {
        const ok = await copyText(pre.textContent ?? '');
        window.clearTimeout(resetTimer);
        button.replaceChildren(ok ? checkIcon : copyIcon);
        const statusText = ok ? '已复制' : '复制失败';
        button.setAttribute('aria-label', statusText);
        button.title = statusText;
        button.dataset.copied = String(ok);
        resetTimer = window.setTimeout(() => {
          button.replaceChildren(copyIcon);
          button.setAttribute('aria-label', '复制代码');
          button.title = '复制代码';
          delete button.dataset.copied;
        }, 1600);
      });
      toolbar.append(button);
    }

    wrapper.append(toolbar, pre);

    if (lineCount > 28) {
      const bar = document.createElement('div');
      bar.className = 'code-expand-bar';
      const button = document.createElement('button');
      button.type = 'button';
      const expandLabel = `展开全部 (${lineCount} 行)`;
      const setCollapsed = (collapsed: boolean) => {
        wrapper.classList.toggle('is-collapsed', collapsed);
        button.setAttribute('aria-expanded', String(!collapsed));
        button.textContent = collapsed ? expandLabel : '收起代码';
      };
      setCollapsed(true);
      button.addEventListener('click', () => setCollapsed(!wrapper.classList.contains('is-collapsed')));
      bar.append(button);
      wrapper.append(bar);
    }
  });
}

function bindTables() {
  document.querySelectorAll<HTMLTableElement>('.markdown-body table').forEach((table) => {
    if (table.parentElement?.classList.contains('table-wrap')) return;
    const wrapper = document.createElement('div');
    wrapper.className = 'table-wrap';
    table.before(wrapper);
    wrapper.append(table);
  });
}

/* ------------------------------------------------------------- 图片查看器 */
function bindImageViewer() {
  if (!site.post.imageViewer) return;

  const open = (src: string, alt: string) => {
    const overlay = document.createElement('div');
    overlay.className = 'iv-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', alt || '图片预览');

    const img = document.createElement('img');
    img.src = src;
    img.alt = alt;

    const close = () => {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };

    overlay.append(img);
    overlay.addEventListener('click', close);
    document.body.append(overlay);
    document.addEventListener('keydown', onKey);
  };

  document.querySelectorAll<HTMLImageElement>('.markdown-body img').forEach((img) => {
    if (img.dataset.zoomable !== undefined) return;
    img.dataset.zoomable = '';
    img.style.cursor = 'zoom-in';
    img.addEventListener('click', () => open(img.currentSrc || img.src, img.alt));
  });
}

/* ---------------------------------------------------------------- mermaid */
let mermaidThemeBound = false;
let mermaidRenderQueue = Promise.resolve();
let mermaidRenderVersion = 0;
let mermaidSvgId = 0;

function renderMermaid() {
  const holders = [...document.querySelectorAll<HTMLElement>('[data-mermaid-done]')];
  if (!holders.length) return;

  // Mermaid 使用全局主题配置，串行渲染并丢弃切页或切换主题后过时的结果。
  const version = ++mermaidRenderVersion;
  mermaidRenderQueue = mermaidRenderQueue.then(async () => {
    if (version !== mermaidRenderVersion || !holders.some((holder) => holder.isConnected)) return;
    const { default: mermaid } = await import('mermaid');
    mermaid.initialize({
      startOnLoad: false,
      theme: html.classList.contains('dark') ? 'dark' : 'default',
      securityLevel: 'loose',
      fontFamily: 'var(--font-sans)',
    });

    for (const holder of holders) {
      if (version !== mermaidRenderVersion) break;
      if (!holder.isConnected) continue;
      const source = holder.dataset.mermaidSource ?? '';
      try {
        const { svg } = await mermaid.render(`mermaid-svg-${mermaidSvgId++}`, source);
        if (holder.isConnected && version === mermaidRenderVersion) {
          holder.innerHTML = svg;
        }
      } catch (error) {
        if (holder.isConnected && version === mermaidRenderVersion) holder.textContent = source;
        console.warn('[mermaid] 渲染失败', error);
      }
    }
  }).catch((error) => {
    console.warn('[mermaid] 初始化失败', error);
  });
}

function bindMermaid() {
  if (!site.post.mermaid) return;
  if (!mermaidThemeBound) {
    mermaidThemeBound = true;
    document.addEventListener('theme-change', renderMermaid);
  }

  const blocks = document.querySelectorAll<HTMLPreElement>('.markdown-body pre[data-language="mermaid"]');
  if (!blocks.length) return;
  for (const pre of blocks) {
    const source = pre.textContent ?? '';
    const holder = document.createElement('div');
    holder.className = 'mermaid-block';
    holder.dataset.mermaidDone = '1';
    holder.dataset.mermaidSource = source;
    holder.textContent = source;
    pre.replaceWith(holder);
  }
  renderMermaid();
}

/* ----------------------------------------------------------------- 搜索 */
interface SearchItem {
  title: string;
  url: string;
  description: string;
  tags: string[];
  body: string;
  date: string;
}

function scoreItem(item: SearchItem, keywords: string[]): number {
  const title = item.title.toLowerCase();
  const tags = item.tags.join(' ').toLowerCase();
  const description = item.description.toLowerCase();
  const body = item.body.toLowerCase();

  let score = 0;
  for (const keyword of keywords) {
    const inTitle = title.includes(keyword);
    const inTags = tags.includes(keyword);
    const inDescription = description.includes(keyword);
    const inBody = body.includes(keyword);
    // 每个关键词都必须命中，否则不算结果（多词搜索更精确）
    if (!inTitle && !inTags && !inDescription && !inBody) return 0;

    if (inTitle) score += title.startsWith(keyword) ? 12 : 8;
    if (inTags) score += 5;
    if (inDescription) score += 3;
    if (inBody) score += 1;
  }
  return score;
}

function appendHighlighted(target: HTMLElement, text: string, matcher: RegExp) {
  let offset = 0;
  for (const match of text.matchAll(matcher)) {
    const start = match.index;
    target.append(document.createTextNode(text.slice(offset, start)));
    const mark = document.createElement('mark');
    mark.className = 'search-mark';
    mark.textContent = match[0];
    target.append(mark);
    offset = start + match[0].length;
  }
  target.append(document.createTextNode(text.slice(offset)));
}

function searchSnippet(item: SearchItem, matcher: RegExp) {
  const body = item.body.replace(/\s+/g, ' ').trim();
  const match = body.matchAll(matcher).next().value;
  if (!match) return item.description;

  // 按 Unicode 字符截取，避免把 emoji 等代理对切成两半。
  const chars = Array.from(body);
  const hit = Array.from(body.slice(0, match.index)).length;
  const hitLength = Array.from(match[0]).length;
  const width = Math.max(108, hitLength);
  const contextBefore = Math.min(36, width - hitLength);
  const start = Math.max(0, Math.min(hit - contextBefore, chars.length - width));
  const end = Math.min(start + width, chars.length);
  return `${start ? '…' : ''}${chars.slice(start, end).join('')}${end < chars.length ? '…' : ''}`;
}

function bindSearch() {
  const dialog = document.querySelector<HTMLDialogElement>('[data-search-dialog]');
  if (!dialog || dialog.dataset.bound) return;
  dialog.dataset.bound = '1';

  const input = dialog.querySelector<HTMLInputElement>('[data-search-input]');
  const list = dialog.querySelector<HTMLElement>('[data-search-results]');
  const empty = dialog.querySelector<HTMLElement>('[data-search-empty]');
  const count = dialog.querySelector<HTMLElement>('[data-search-count]');
  if (!input || !list || !empty) return;

  let index: SearchItem[] | null = null;
  let loading: Promise<void> | null = null;
  let results: SearchItem[] = [];
  let active = -1;

  const loadIndex = () => {
    loading ??= fetch('/search.json')
      .then((response) => response.json())
      .then((data: SearchItem[]) => {
        index = data;
      })
      .catch(() => {
        index = [];
      });
    return loading;
  };

  const setActive = (next: number) => {
    const items = [...list.querySelectorAll<HTMLElement>('[data-search-item]')];
    if (!items.length) return;
    active = (next + items.length) % items.length;
    items.forEach((item, i) => {
      item.classList.toggle('is-active', i === active);
      item.setAttribute('aria-selected', String(i === active));
    });
    items[active]?.scrollIntoView({ block: 'nearest' });
  };

  const render = (keyword: string) => {
    const trimmed = keyword.trim().toLowerCase();
    list.replaceChildren();

    if (!trimmed || !index) {
      empty.hidden = false;
      empty.textContent = index ? '输入关键词开始搜索' : '正在加载索引…';
      if (count) count.textContent = '';
      results = [];
      return;
    }

    const keywords = [...new Set(trimmed.split(/\s+/))];
    const alternatives = [...keywords].sort((a, b) => b.length - a.length)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const matcher = new RegExp(alternatives.join('|'), 'giu');
    results = index
      .map((item) => ({ item, score: scoreItem(item, keywords) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, site.search.limit)
      .map(({ item }) => item);

    empty.hidden = results.length > 0;
    if (!results.length) empty.textContent = `没有找到与「${keyword}」相关的文章`;

    for (const item of results) {
      const li = document.createElement('li');
      const link = document.createElement('a');
      link.href = item.url;
      link.dataset.searchItem = '';
      link.className =
        'flex flex-col gap-1 rounded-md px-3 py-2.5 transition-colors hover:bg-primary/8 [&.is-active]:bg-primary/10';

      const title = document.createElement('span');
      title.className = 'font-display text-[0.95rem] font-medium text-ink-strong';
      appendHighlighted(title, item.title, matcher);

      const snippet = document.createElement('span');
      snippet.className = 'line-clamp-2 text-[0.82rem] leading-relaxed text-ink-soft';
      appendHighlighted(snippet, searchSnippet(item, matcher), matcher);

      const meta = document.createElement('span');
      meta.className = 'line-clamp-1 text-[0.76rem] text-ink-muted';
      appendHighlighted(meta, [item.date, ...item.tags].join(' · '), matcher);

      link.append(title);
      if (snippet.textContent) link.append(snippet);
      link.append(meta);
      li.append(link);
      list.append(li);
    }

    active = -1;
    if (count) count.textContent = results.length ? `${results.length} 条结果` : '';
  };

  const open = async () => {
    if (!dialog.open) dialog.showModal();
    input.focus();
    await loadIndex();
    render(input.value);
  };

  const close = () => {
    if (dialog.open) dialog.close();
  };

  // 导航栏按钮 + Ctrl/⌘ + K
  document.querySelectorAll('[data-search-open]').forEach((btn) => {
    btn.addEventListener('click', open);
  });

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });

  input.addEventListener('input', () => render(input.value));

  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive(active + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(active < 0 ? results.length - 1 : active - 1);
    } else if (event.key === 'Enter') {
      const item = list.querySelectorAll<HTMLAnchorElement>('[data-search-item]')[active];
      if (item) {
        event.preventDefault();
        item.click();
        close();
      }
    }
  });
}

/** 全局快捷键：Ctrl/⌘ + K 打开搜索 */
let hotkeyBound = false;
function bindSearchHotkey() {
  if (hotkeyBound) return;
  hotkeyBound = true;
  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      const trigger = document.querySelector<HTMLButtonElement>('[data-search-open]');
      if (!trigger) return;
      event.preventDefault();
      trigger.click();
    }
  });
}

/* ------------------------------------------------------- 进度 / 目录 / 回顶 */
let currentScrollUpdate: (() => void) | null = null;
let scrollBound = false;

function scrollActiveToc(toc: HTMLElement, link: HTMLElement, behavior: ScrollBehavior) {
  if (!toc.clientHeight || toc.scrollHeight <= toc.clientHeight) return;
  const bounds = toc.getBoundingClientRect();
  const item = link.getBoundingClientRect();
  const inset = 16;
  if (item.top < bounds.top + inset || item.bottom > bounds.bottom - inset) {
    const top = toc.scrollTop + item.top - bounds.top - (toc.clientHeight - item.height) / 2;
    toc.scrollTo({ top, behavior });
  }
}

function bindScroll() {
  const circle = document.querySelector<SVGCircleElement>('[data-progress-circle]');
  const text = document.querySelector<HTMLElement>('[data-progress-text]');
  const readingBar = document.querySelector<HTMLElement>('[data-reading-bar]');
  const backToTop = document.querySelector<HTMLButtonElement>('[data-back-to-top]');
  const navbar = document.querySelector<HTMLElement>('[data-navbar]');
  const mobileDrawer = document.querySelector<HTMLDialogElement>('[data-mobile-toc-drawer]');
  const tocLists = [...document.querySelectorAll<HTMLElement>('[data-toc]')].map((toc) => ({
    toc,
    links: [...toc.querySelectorAll<HTMLAnchorElement>('[data-toc-link]')],
  }));
  const headings = (tocLists[0]?.links ?? [])
    .map((link) => document.getElementById(link.dataset.tocLink ?? ''))
    .filter((el): el is HTMLElement => Boolean(el));
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let activeHeading: HTMLElement | undefined;

  // 首页 fixed 大图：离开首屏时同时切换背景模糊和导航栏。
  const bannerBg = document.querySelector<HTMLElement>('[data-home-bg]');
  const bannerSection = document.querySelector<HTMLElement>('[data-home-banner]');
  const bannerThreshold = () =>
    Math.max(((bannerSection?.offsetHeight ?? window.innerHeight) || 0) * 0.5, 200);
  let bannerBlurred: boolean | undefined;

  const updateBanner = (scrollTop: number) => {
    if (!bannerBg) {
      navbar?.classList.remove('is-over-banner');
      return;
    }
    const blurred = scrollTop >= bannerThreshold();
    if (blurred === bannerBlurred) return;
    bannerBlurred = blurred;
    navbar?.classList.toggle('is-over-banner', !blurred);
    bannerBg.style.filter = `blur(${blurred ? 15 : 0}px)`;
    // Safari 老版本
    (bannerBg.style as CSSStyleDeclaration & { webkitFilter?: string }).webkitFilter =
      `blur(${blurred ? 15 : 0}px)`;
  };

  const update = () => {
    const scrollTop = window.scrollY;
    updateBanner(scrollTop);
    const height = document.documentElement.scrollHeight - window.innerHeight;
    const percent = height > 0 ? Math.min(100, Math.max(0, (scrollTop / height) * 100)) : 0;

    if (circle) circle.style.strokeDashoffset = String(100 - percent);
    if (text) text.textContent = String(Math.round(percent));
    if (readingBar) readingBar.style.transform = `scaleX(${percent / 100})`;

    if (backToTop) {
      const visible = scrollTop > 320;
      backToTop.classList.toggle('is-visible', visible);
      backToTop.inert = !visible;
    }

    // 目录只滚动自己的容器，避免把文档滚离当前阅读位置。
    if (headings.length) {
      let current = headings[0]!;
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top <= 140) current = heading;
      }
      if (current !== activeHeading) {
        activeHeading = current;
        for (const { toc, links } of tocLists) {
          for (const link of links) {
            const isActive = link.dataset.tocLink === current.id;
            link.classList.toggle('is-active', isActive);
            if (isActive) {
              link.setAttribute('aria-current', 'location');
              scrollActiveToc(toc, link, reducedMotion.matches ? 'instant' : 'smooth');
            } else {
              link.removeAttribute('aria-current');
            }
          }
        }
      }
    }

    if (mobileDrawer?.open && getComputedStyle(mobileDrawer).display === 'none') {
      mobileDrawer.close();
    }
  };

  if (backToTop) {
    backToTop.onclick = () => window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'instant' : 'smooth' });
  }

  currentScrollUpdate = update;
  update();

  if (!scrollBound) {
    scrollBound = true;
    let ticking = false;
    const scheduleUpdate = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        ticking = false;
        currentScrollUpdate?.();
      });
    };
    document.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
  }
}

/* ----------------------------------------------------------- 标题锚点复制 */
function bindHeadingAnchors() {
  document.querySelectorAll<HTMLElement>('.markdown-body :is(h2, h3, h4)[id]').forEach((heading) => {
    if (heading.querySelector('.heading-anchor')) return;
    const id = heading.id;
    if (!id) return;

    const anchor = document.createElement('a');
    anchor.className = 'heading-anchor';
    anchor.href = `#${encodeURIComponent(id)}`;
    anchor.textContent = '#';
    anchor.setAttribute('aria-label', '复制章节链接');
    anchor.title = '复制章节链接';

    let resetTimer = 0;
    anchor.addEventListener('click', async (event) => {
      event.preventDefault();
      const url = new URL(window.location.href);
      url.hash = encodeURIComponent(id);
      window.history.replaceState(null, '', url);
      const ok = await copyText(url.href);
      window.clearTimeout(resetTimer);
      anchor.textContent = ok ? '✓' : '#';
      const label = ok ? '已复制章节链接' : '复制失败';
      anchor.setAttribute('aria-label', label);
      anchor.title = label;
      anchor.dataset.copied = String(ok);
      resetTimer = window.setTimeout(() => {
        anchor.textContent = '#';
        anchor.setAttribute('aria-label', '复制章节链接');
        anchor.title = '复制章节链接';
        delete anchor.dataset.copied;
      }, 1400);
    });

    heading.append(anchor);
  });
}

/* ------------------------------------------------------------------ 启动 */
function init() {
  bindThemeToggle();
  bindMobileMenu();
  bindMobileToc();
  bindTyping();
  bindHeadingAnchors();
  bindCodeBlocks();
  bindTables();
  bindImageViewer();
  bindMermaid();
  bindSearch();
  bindSearchHotkey();
  bindScroll();
}

onPageLoad(init);
