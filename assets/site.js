// 記事・作品の追加は管理画面（/manage/）から。ふだんこのファイルを直す必要はありません。
const $ = id => document.getElementById(id);
const base = document.documentElement.dataset.base || "";
const calm = matchMedia("(prefers-reduced-motion:reduce)").matches;

// ===== ページごとの準備 =====
const seer = new IntersectionObserver(es => es.forEach(e => {
  if (e.isIntersecting) { e.target.classList.add("seen"); seer.unobserve(e.target); }
}), { threshold: .4 });

function setup() {
  document.querySelectorAll(".underline,.none .pen").forEach(el => {
    el.querySelectorAll("path,circle").forEach(p => p.setAttribute("pathLength", 1));
    seer.observe(el);
  });
  setupFilters(); setupContact(); setupIntro(); setupToc();
}

// ブログのタグしぼりこみ
function setupFilters() {
  const box = $("filters");
  if (!box) return;
  const posts = [...document.querySelectorAll(".post")];
  const tags = [...new Set(posts.map(p => p.dataset.tag).filter(Boolean))];
  if (tags.length < 2) return;
  ["", ...tags].forEach(tag => {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = tag || "すべて"; b.setAttribute("aria-pressed", !tag);
    b.onclick = () => {
      [...box.children].forEach(x => x.setAttribute("aria-pressed", x === b));
      posts.forEach(p => p.hidden = !!tag && p.dataset.tag !== tag);
    };
    box.append(b);
  });
}

// 記事の目次（本文の見出しから自動で作ります。今読んでいる見出しに色がつきます）
let tocSeer;
function setupToc() {
  if (tocSeer) tocSeer.disconnect();
  const box = $("toc");
  if (!box) return;
  const heads = [...document.querySelectorAll(".prose h2,.prose h3")].filter(h => h.textContent.trim());
  if (!heads.length) return box.remove();
  const list = document.createElement("ul"), links = new Map();
  heads.forEach((h, i) => {
    h.id = h.id || `h-${i + 1}`; h.tabIndex = -1;
    const li = document.createElement("li"), a = document.createElement("a");
    a.href = `#${h.id}`; a.textContent = h.textContent.trim();
    a.onclick = e => { e.preventDefault(); if (!wide.matches) box.open = false; h.scrollIntoView(); h.focus({ preventScroll: true }); };
    if (h.tagName === "H3") li.className = "sub";
    li.append(a); list.append(li); links.set(h, a);
  });
  box.lastElementChild.replaceChildren(list);
  const wide = matchMedia("(min-width:1180px)");
  box.open = wide.matches;
  tocSeer = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) links.forEach((a, h) => a.classList.toggle("now", h === e.target));
  }), { rootMargin: "-60px 0px -65% 0px" });
  heads.forEach(h => tocSeer.observe(h));
}

// お問い合わせ（入力内容をメールアプリに渡します）
function setupContact() {
  const form = $("mailForm");
  if (!form) return;
  const mail = $("mailLink").textContent.trim();
  form.onsubmit = e => {
    e.preventDefault();
    const f = new FormData(form);
    const subject = `【${f.get("kind")}】${f.get("name")}さんより`;
    const body = String(f.get("body")).replace(/\r?\n/g, "\r\n");
    $("formNote").textContent = "メールアプリの画面で送信すると届きます。開かないときは、メールアドレスへ直接お送りください。";
    location.href = `mailto:${mail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };
  $("copyMail").onclick = async e => {
    const b = e.currentTarget;
    try { await navigator.clipboard.writeText(mail); b.textContent = "コピーしました"; }
    catch { getSelection().selectAllChildren($("mailLink")); b.textContent = "アドレスを選択しました"; }
    setTimeout(() => b.textContent = "アドレスをコピー", 2500);
  };
}

// トップ動画（assets/intro.mp4 があるときだけ。「動画を見る」を押すと流れます）
let introTimer;
function setupIntro() {
  const box = $("intro");
  clearInterval(introTimer);
  if (!box) return;
  const v = box.querySelector("video"), play = $("introPlay"), hero = $("top");
  let last = 0, still = 0;
  const isOn = () => box.classList.contains("on");
  const close = () => {
    clearInterval(introTimer); box.classList.remove("on"); hero.classList.remove("filming"); v.pause();
  };
  const run = () => { const p = v.play(); if (p) p.catch(() => { if (isOn()) play.hidden = false; }); };
  const start = () => {
    play.hidden = true; box.classList.remove("ready"); box.classList.add("on"); hero.classList.add("filming");
    v.muted = true; v.preload = "auto";
    if (v.currentTime > 0) v.currentTime = 0;
    run(); last = v.currentTime; still = 0;
    // 進んでいるか見張り、止まっていたら再生ボタンを出す
    clearInterval(introTimer);
    introTimer = setInterval(() => {
      if (!v.isConnected) return clearInterval(introTimer);
      if (v.currentTime > last) { still = 0; play.hidden = true; }
      else if (++still >= 3) play.hidden = false;
      last = v.currentTime;
    }, 1000);
  };
  // 画面のどこかを押せば動き出す。読み込みごと固まっていたら、読み直す
  const wake = () => { if (play.hidden && !v.paused) return; play.hidden = true; still = 0; if (v.error || v.readyState < 3 && v.networkState !== 1 && v.networkState !== 2) v.load(); run(); };
  v.addEventListener("error", close); // 読み込めないときは、待たせずにサイトを見せる
  v.addEventListener("playing", () => box.classList.add("ready"));
  v.onended = close;
  v.onclick = play.onclick = wake;
  $("introSkip").onclick = close;
  $("introAgain").onclick = () => { scrollTo({ top: 0 }); start(); };
}

// ===== ページ移動（BGMを止めずに中身だけ入れ替え、クレヨンの線で切り替え） =====
const wipe = $("wipe");
async function stroke(from, to) {
  if (calm || !document.documentElement.classList.contains("motion") || !wipe.animate) return;
  wipe.style.visibility = "visible";
  await Promise.all([...wipe.children].map((p, i) => p.animate(
    [{ strokeDashoffset: from }, { strokeDashoffset: to }],
    { duration: 300, delay: i * 55, easing: "ease-in-out", fill: "both" }).finished));
}
let moving = 0;
async function go(url, push) {
  const me = ++moving;
  let doc;
  try {
    const [res] = await Promise.all([fetch(url), stroke(1.4, 0)]);
    if (!res.ok) throw 0;
    doc = new DOMParser().parseFromString(await res.text(), "text/html");
    if (!doc.querySelector("main")) throw 0;
  } catch { location.href = url; return; }
  if (me !== moving) return;
  if (push) history.pushState(null, "", url);
  document.title = doc.title;
  document.querySelector("main").replaceWith(doc.querySelector("main"));
  document.querySelector("nav").replaceWith(doc.querySelector("nav"));
  scrollTo({ top: 0, behavior: "instant" });
  setup();
  await stroke(0, -1.4);
  if (me === moving) wipe.style.visibility = "hidden";
}
document.addEventListener("click", e => {
  const a = e.target.closest("a");
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target || a.hasAttribute("data-full")) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin || !u.pathname.startsWith(base + "/") || /\.\w+$/.test(u.pathname) || u.hash) return;
  e.preventDefault();
  if (u.pathname === location.pathname) scrollTo({ top: 0 }); else go(u.href, true);
});
addEventListener("popstate", () => go(location.href, false));

// ===== スマホのメニュー（リンクや外側を押す、Escキーで閉じる） =====
const menuBtn = $("menuToggle");
const setMenu = open => menuBtn.setAttribute("aria-expanded", open);
menuBtn.onclick = () => setMenu(menuBtn.getAttribute("aria-expanded") !== "true");
document.addEventListener("click", e => {
  if (!e.target.closest("#menuToggle") && (e.target.closest("a") || !e.target.closest("#menu"))) setMenu(false);
});
addEventListener("keydown", e => {
  if (e.key === "Escape" && menuBtn.getAttribute("aria-expanded") === "true") { setMenu(false); menuBtn.focus(); }
});

// ===== BGM =====
const btn = $("bgmToggle"), B = { file: btn.dataset.file, start: +btn.dataset.start, length: +btn.dataset.length, volume: +btn.dataset.volume };
let bgm = null, on = false;
async function loadBgm() {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  ctx.resume();
  const res = await fetch(B.file);
  if (!res.ok) throw 0;
  const src = ctx.createBufferSource(), gain = ctx.createGain();
  src.buffer = await ctx.decodeAudioData(await res.arrayBuffer());
  src.loop = true;
  if (B.length) { src.loopStart = B.start; src.loopEnd = B.start + B.length; }
  gain.gain.value = B.volume;
  src.connect(gain).connect(ctx.destination);
  src.start(0, B.length ? 1 : 0);
  return ctx;
}
btn.onclick = async () => {
  btn.disabled = true;
  try {
    if (!bgm) { btn.textContent = "読み込み中"; bgm = await loadBgm(); }
    else if (on) await bgm.suspend(); else await bgm.resume();
    on = !on;
    btn.textContent = on ? "BGM ON" : "BGM OFF";
  } catch { bgm = null; on = false; btn.textContent = "再生できません"; }
  btn.setAttribute("aria-pressed", on);
  btn.disabled = false;
};

setup();
