// 管理画面：書いた内容を、GitHubのAPIでそのまま保存します
(() => {
const $ = id => document.getElementById(id), app = $("app");
const repo = app.dataset.repo, br = app.dataset.branch, base = document.documentElement.dataset.base || "";
const raw = `https://raw.githubusercontent.com/${repo}/${br}`;
const KEY = "crevix-key", DRAFT = "crevix-draft";
const pf = $("postForm"), wf = $("workForm"), sf = $("setForm"), body = $("body");
let key = localStorage.getItem(KEY), editing = { post: null, work: null }, settings = null, busy = false;
const pics = new Map(); // 本文に入れた、まだ送っていない画像

// ----- 通信 -----
async function api(path, method = "GET", data) {
  let r;
  try {
    r = await fetch("https://api.github.com" + path, { method, cache: "no-store", body: data && JSON.stringify(data),
      headers: { Authorization: "Bearer " + key, Accept: "application/vnd.github+json" } });
  } catch { throw Error("通信できませんでした。電波を確かめて、もう一度押してください。"); }
  if (r.ok) return r.status === 204 ? null : r.json();
  const e = Error({ 401: "鍵が使えません。期限が切れていたら、設定から鍵を消して作り直してください。",
    403: "この鍵では保存できません。Contentsが「Read and write」か確かめてください。",
    404: "リポジトリが見つかりません。鍵で選んだリポジトリを確かめてください。",
    409: "ほかの更新と重なりました。少し待って、もう一度押してください。",
    422: "ほかの更新と重なりました。「直す・消す」から開き直してください。" }[r.status] || `保存できませんでした（${r.status}）。`);
  e.status = r.status; throw e;
}
const b64 = buf => new Promise(ok => { const f = new FileReader(); f.onload = () => ok(f.result.split(",")[1]); f.readAsDataURL(buf instanceof Blob ? buf : new Blob([buf])); });
const url = p => `/repos/${repo}/contents/${p.split("/").map(encodeURIComponent).join("/")}`;
const put = async (path, data, message, sha) => (await api(url(path), "PUT", { message, content: await b64(data), branch: br, ...(sha && { sha }) })).content.sha;
const del = (path, sha, message) => api(url(path), "DELETE", { message, sha, branch: br });
async function folder(dir) {
  const [owner, name] = repo.split("/");
  const r = await api("/graphql", "POST", { query: `query($o:String!,$n:String!,$e:String!){repository(owner:$o,name:$n){object(expression:$e){... on Tree{entries{name oid object{... on Blob{text}}}}}}}`, variables: { o: owner, n: name, e: `${br}:${dir}` } });
  if (!r.data || !r.data.repository) throw Error("一覧を読み込めませんでした。鍵で選んだリポジトリを確かめてください。");
  return (r.data.repository.object?.entries || []).filter(f => /\.(html|md)$/.test(f.name)).map(f => ({ path: `${dir}/${f.name}`, sha: f.oid, ...parse(f.object.text || "") })).reverse();
}
function parse(t) {
  const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/), o = { body: m ? m[2].trim() : t };
  (m ? m[1] : "").split(/\r?\n/).forEach(l => { const i = l.indexOf(":"); if (i < 1) return; const v = l.slice(i + 1).trim(); try { o[l.slice(0, i)] = JSON.parse(v); } catch { o[l.slice(0, i)] = v; } });
  return o;
}
const pack = (o, text) => `---\n${Object.entries(o).map(([k, v]) => `${k}: ${k === "date" ? v : JSON.stringify(v)}`).join("\n")}\n---\n${text.replace(/\{(?=[{%])/g, "&#123;")}\n`;
const esc = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
function stamp() {
  const d = new Date(Date.now() + 9 * 36e5).toISOString(); // 日本時間
  return { file: d.slice(0, 10) + "-" + d.slice(11, 19).replace(/:/g, ""), date: d.slice(0, 19).replace("T", " ") + " +0900" };
}
// 画像は長辺1600pxまで縮めます（位置情報などの記録も消えます）
async function shrink(file) {
  const src = URL.createObjectURL(file), im = new Image(); im.src = src;
  try { await im.decode(); } catch { throw Error("この画像は読み込めませんでした。PNGかJPEGで試してください。"); }
  const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas");
  c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
  URL.revokeObjectURL(src);
  return new Promise(ok => c.toBlob(ok, "image/jpeg", .9));
}

// ----- 画面 -----
let sayT;
function say(text, link, stay) {
  const p = $("say"); clearTimeout(sayT); p.hidden = false; p.textContent = text;
  if (link) { const a = document.createElement("a"); a.href = link; a.target = "_blank"; a.textContent = "見る"; p.append(" ", a); }
  if (!stay) sayT = setTimeout(() => p.hidden = true, 9000);
}
async function run(job, text) {
  if (busy) return; busy = true; say(text, null, true);
  app.querySelectorAll("button").forEach(b => b.disabled = true);
  try { await job(); } catch (e) { say(e.message || "うまくいきませんでした。もう一度押してください。", null, true); }
  busy = false; app.querySelectorAll("button").forEach(b => b.disabled = false);
}
// 公開されたか確かめて知らせる
async function watch(path) {
  const u = base + path;
  say("保存しました。サイトに載るまで1〜2分かかります。", null, true);
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 8000));
    try { if ((await fetch(u + "?" + Date.now(), { method: "HEAD" })).ok) return say("公開されました。", u, true); } catch {}
  }
  say("保存はできています。反映に時間がかかっているので、少しあとでサイトを見てください。", null, true);
}
function tab(name) {
  app.querySelectorAll("[data-panel]").forEach(p => p.hidden = p.dataset.panel !== name);
  app.querySelectorAll("[data-tab]").forEach(b => b.setAttribute("aria-pressed", b.dataset.tab === name));
  if (name === "list") run(list, "読み込んでいます");
  if (name === "set") run(loadSettings, "読み込んでいます");
}
app.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => tab(b.dataset.tab));
function open() { $("login").hidden = !!key; $("desk").hidden = !key; if (key) tab("post"); }

// ----- 鍵 -----
$("repoName").textContent = repo.split("/")[1];
$("keyLink").href = "https://github.com/settings/personal-access-tokens/new?" + new URLSearchParams({ name: "Crevix Studio", description: "サイトの管理画面用", target_name: repo.split("/")[0], expires_in: 365, contents: "write" });
$("login").onsubmit = e => { e.preventDefault(); run(async () => {
  key = $("key").value.trim();
  try { await api(`/repos/${repo}/contents/_data`); } catch (x) { key = null; throw x; }
  localStorage.setItem(KEY, key); $("key").value = ""; open(); say("準備ができました。");
}, "確かめています"); };
$("logout").onclick = () => { localStorage.removeItem(KEY); key = null; open(); };

// ----- 記事 -----
document.execCommand("defaultParagraphSeparator", false, "p");
function clean(node) { // 使ってよい形だけを残す
  const out = document.createElement("div"), ok = { H2: "h2", H3: "h3", P: "p", DIV: "p", B: "strong", STRONG: "strong", I: "em", EM: "em", UL: "ul", OL: "ol", LI: "li", BLOCKQUOTE: "blockquote", PRE: "pre", CODE: "code", BR: "br", A: "a", IMG: "img" };
  (function walk(from, to) {
    from.childNodes.forEach(n => {
      if (n.nodeType === 3) return to.append(n.data.replace(/\u00a0/g, " "));
      if (n.nodeType !== 1 || /^(SCRIPT|STYLE)$/.test(n.tagName)) return;
      const t = ok[n.tagName]; if (!t) return walk(n, to);
      const e = document.createElement(t);
      if (t === "a") { if (!/^(https?:|mailto:|\/)/i.test(n.getAttribute("href") || "")) return walk(n, to); e.setAttribute("href", n.getAttribute("href")); }
      if (t === "img") { const s = n.dataset.path || ""; e.setAttribute("src", s ? base + s : n.getAttribute("src")); e.alt = n.alt; }
      walk(n, e); to.append(e);
    });
  })(node, out);
  [...out.childNodes].forEach(n => { if (n.nodeType === 3 && n.data.trim() || n.nodeType === 1 && /^(IMG|STRONG|EM|A|CODE)$/.test(n.tagName)) { const p = document.createElement("p"); n.replaceWith(p); p.append(n); } });
  out.querySelectorAll("p").forEach(p => { if (!p.textContent.trim() && !p.querySelector("img")) p.remove(); });
  return out;
}
function show(html) { // 保存済みの本文を編集欄へ
  const d = new DOMParser().parseFromString(html, "text/html"), c = clean(d.body);
  c.querySelectorAll("img").forEach(i => { const s = i.getAttribute("src"); if (s.startsWith(base + "/assets/")) { i.dataset.path = s.slice(base.length); i.src = raw + i.dataset.path; } });
  body.replaceChildren(...c.childNodes);
}
let range = null;
document.addEventListener("selectionchange", () => { const s = getSelection(); if (s.rangeCount && body.contains(s.anchorNode)) range = s.getRangeAt(0).cloneRange(); });
function back() { body.focus(); if (range) { const s = getSelection(); s.removeAllRanges(); s.addRange(range); } }
app.querySelectorAll("[data-cmd]").forEach(b => {
  b.onmousedown = e => e.preventDefault();
  b.onclick = () => {
    const c = b.dataset.cmd;
    if (c === "img") return $("bodyImg").click();
    back();
    if (c === "link") { const u = prompt("リンク先のURL", "https://"); if (!u || !/^https?:\/\/\S+$/.test(u)) return; back();
      getSelection().isCollapsed ? document.execCommand("insertHTML", false, `<a href="${esc(u)}">${esc(u)}</a>`) : document.execCommand("createLink", false, u); }
    else if (c === "bold") document.execCommand("bold");
    else if (c === "ul") document.execCommand("insertUnorderedList");
    else document.execCommand("formatBlock", false, c);
    draft();
  };
});
body.onpaste = e => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); };
$("bodyImg").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try {
    const blob = await shrink(f), path = `/assets/posts/${stamp().file}.jpg`, im = document.createElement("img"), p = document.createElement("p"), next = document.createElement("p");
    im.src = URL.createObjectURL(blob); im.dataset.path = path; im.alt = ""; pics.set(path, blob); p.append(im); next.append(document.createElement("br"));
    let at = range && body.contains(range.startContainer) ? range.startContainer : null;
    while (at && at.parentNode !== body && at !== body) at = at.parentNode;
    at && at !== body ? at.after(p, next) : body.append(p, next);
    const r = document.createRange(); r.setStart(next, 0); range = r; back(); draft();
  } catch (x) { say(x.message); }
};
function draft() { // 書きかけの自動保存（この端末の中だけ。未送信の画像は残りません）
  const c = clean(body); c.querySelectorAll("img").forEach(i => { if (pics.has((i.getAttribute("src") || "").slice(base.length))) i.remove(); });
  try { localStorage.setItem(DRAFT, JSON.stringify({ title: pf.elements.title.value, tag: pf.elements.tag.value, html: c.innerHTML, edit: editing.post })); } catch {}
}
pf.oninput = draft;
function clearPost() { pf.reset(); body.replaceChildren(); pics.clear(); editing.post = null; localStorage.removeItem(DRAFT); label(); }
function label() {
  pf.querySelector("[type=submit]").textContent = editing.post ? "直した内容を公開する" : "公開する";
  wf.querySelector("[type=submit]").textContent = editing.work ? "直した内容を公開する" : "公開する";
}
pf.onsubmit = e => { e.preventDefault(); run(async () => {
  const c = clean(body), title = pf.elements.title.value.trim(); if (!c.childNodes.length) throw Error("本文が空です。");
  for (const [path, blob] of [...pics]) if (c.querySelector(`img[src="${base + path}"]`)) { await put(path.slice(1), blob, "画像を追加"); pics.delete(path); }
  const s = stamp(), old = editing.post, path = old?.path || `_posts/${s.file}.html`;
  const text = pack({ title, tag: pf.elements.tag.value.trim(), date: old?.date || s.date }, [...c.childNodes].map(n => n.outerHTML || n.data).join("\n"));
  await put(path, text, `${old ? "記事を更新" : "記事を投稿"}：${title}`, old?.sha);
  clearPost();
  old ? say("保存しました。1〜2分でサイトに反映されます。") : watch("/blog/" + path.slice(7).replace(/\.\w+$/, "/"));
}, "公開しています"); };

// ----- 作品 -----
wf.elements.file.onchange = () => { const f = wf.elements.file.files[0]; $("workShot").hidden = !f; if (f) $("workShot").src = URL.createObjectURL(f); };
function clearWork() { wf.reset(); $("workShot").hidden = true; editing.work = null; label(); }
wf.onsubmit = e => { e.preventDefault(); run(async () => {
  const f = wf.elements.file.files[0], old = editing.work, s = stamp(), title = wf.elements.title.value.trim(); if (!f && !old) throw Error("画像を選んでください。");
  let image = old?.image; if (f) { image = s.file + ".jpg"; await put("assets/works/" + image, await shrink(f), "作品の画像を追加"); }
  const note = wf.elements.note.value.trim().split(/\n{2,}/).filter(Boolean).map(t => `<p>${esc(t).replace(/\n/g, "<br>")}</p>`).join("\n");
  await put(old?.path || `_works/${s.file}.html`, pack({ title, date: old?.date || s.date, image, ...(old?.link && { link: old.link }) }, note), `${old ? "作品を更新" : "作品を追加"}：${title}`, old?.sha);
  clearWork();
  f ? watch("/assets/works/" + image) : say("保存しました。1〜2分でサイトに反映されます。");
}, "公開しています"); };
app.querySelectorAll("[data-clear]").forEach(b => b.onclick = () => { if (confirm("入力した内容を消しますか？")) b.dataset.clear === "post" ? clearPost() : clearWork(); });

// ----- 直す・消す -----
async function list() {
  const [ps, ws] = await Promise.all([folder("_posts"), folder("_works")]);
  fill($("posts"), ps, "まだ記事はありません。", o => {
    editing.post = { path: o.path, sha: o.sha, date: o.date }; pics.clear(); pf.elements.title.value = o.title || ""; pf.elements.tag.value = o.tag || ""; show(o.body); label(); draft(); tab("post"); scrollTo(0, 0);
  });
  fill($("works"), ws, "まだ作品はありません。", o => {
    clearWork(); editing.work = o; wf.elements.title.value = o.title || ""; const d = new DOMParser().parseFromString(o.body.replace(/<br>/g, "\n").replace(/<\/p>\s*<p>/g, "\n\n"), "text/html"); wf.elements.note.value = d.body.textContent;
    $("workShot").src = `${raw}/assets/works/${encodeURIComponent(o.image)}`; $("workShot").hidden = false; label(); tab("work"); scrollTo(0, 0);
  });
  $("say").hidden = true;
}
function fill(box, items, none, edit) {
  box.replaceChildren(...items.map(o => {
    const r = document.createElement("div"), s = document.createElement("span"), d = document.createElement("small"), a = document.createElement("button"), b = document.createElement("button");
    r.className = "row"; s.textContent = o.title || o.path; d.textContent = o.path.split("/")[1].slice(0, 10); s.append(d); a.type = b.type = "button"; a.textContent = "直す"; b.textContent = "消す";
    a.onclick = () => { if (o.path.startsWith("_posts") && (pf.elements.title.value || body.textContent.trim()) && !confirm("書きかけの記事があります。消して、この記事を開きますか？")) return; edit(o); };
    b.onclick = () => { if (confirm(`「${o.title}」を消しますか？サイトからも消えます。`)) run(async () => {
      await del(o.path, o.sha, `削除：${o.title}`); if (editing.post?.path === o.path) clearPost(); if (editing.work?.path === o.path) clearWork(); r.remove(); say("消しました。1〜2分でサイトに反映されます。"); }, "消しています"); };
    r.append(s, a, b); return r;
  }));
  if (!items.length) box.textContent = none;
}

// ----- 設定 -----
let introSha = null, shortSha = null;
// 動画を替えたり外したりしたら、前の動画から作った短い版も消す
const dropShort = async () => { if (shortSha) { await del("assets/intro-short.mp4", shortSha, "短いトップ動画を外す"); shortSha = null; } };
async function loadSettings() {
  const [f, dir] = await Promise.all([api(url("_data/settings.json") + "?ref=" + br), api(url("assets") + "?ref=" + br)]);
  settings = { sha: f.sha, data: JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(f.content.replace(/\s/g, "")), c => c.charCodeAt(0)))) };
  introSha = dir.find(x => x.name === "intro.mp4")?.sha || null; shortSha = dir.find(x => x.name === "intro-short.mp4")?.sha || null; $("noIntro").hidden = !introSha;
  const d = settings.data; sf.reset(); sf.elements.profile.value = d.profile; sf.elements.mail.value = d.mail; sf.elements.google.value = d.google || "";
  sf.elements.facts.value = (d.facts || []).map(f => `${f.name}：${f.value}`).join("\n");
  $("snsRows").replaceChildren(...[...d.sns, { name: "", url: "", note: "" }].map(s => { const r = document.createElement("div"); r.className = "sns-row";
    r.innerHTML = '<label>名前<input data-k="name"></label><label>URL<input data-k="url" type="url" placeholder="https://"></label><label class="wide">ひとこと（なくてもOK）<input data-k="note"></label>';
    r.querySelector("[data-k=name]").value = s.name; r.querySelector("[data-k=url]").value = s.url; r.querySelector("[data-k=note]").value = s.note || ""; return r; }));
  $("say").hidden = true;
}
sf.onsubmit = e => { e.preventDefault(); run(async () => {
  if (!settings) throw Error("設定を読み込めていません。タブを押し直してください。");
  const d = { ...settings.data }, face = sf.elements.face.files[0], intro = sf.elements.intro.files[0];
  if (intro && intro.size > 30e6) throw Error("動画が30MBを超えています。短くするか、画質を下げてください。");
  d.sns = [...$("snsRows").children].map(r => ({ name: r.querySelector("[data-k=name]").value.trim(), url: r.querySelector("[data-k=url]").value.trim(), note: r.querySelector("[data-k=note]").value.trim() })).filter(s => s.name);
  d.profile = sf.elements.profile.value.trim().replace(/\r\n/g, "\n"); d.mail = sf.elements.mail.value.trim();
  d.facts = sf.elements.facts.value.split(/\r?\n/).map(l => l.match(/^\s*([^：:]+)[：:]\s*(.+?)\s*$/)).filter(Boolean).map(m => ({ name: m[1].trim(), value: m[2] }));
  const code = sf.elements.google.value.trim(); d.google = (code.match(/content=["']([^"']+)/) || [, code])[1];
  if (face) { const p = `assets/img/face-${stamp().file}.jpg`; await put(p, await shrink(face), "自己紹介の絵を変更"); d.face = "/" + p; }
  if (intro) { introSha = await put("assets/intro.mp4", intro, "トップ動画を変更", introSha); await dropShort(); }
  settings.sha = await put("_data/settings.json", JSON.stringify(d, null, 2) + "\n", "設定を変更", settings.sha); settings.data = d;
  await loadSettings(); say("保存しました。1〜2分でサイトに反映されます。");
}, "保存しています"); };
$("noIntro").onclick = () => { if (confirm("トップ動画を外しますか？")) run(async () => { await del("assets/intro.mp4", introSha, "トップ動画を外す"); introSha = null; await dropShort(); $("noIntro").hidden = true; say("外しました。1〜2分でサイトに反映されます。"); }, "外しています"); };

// 書きかけの復元
try { const d = JSON.parse(localStorage.getItem(DRAFT)); if (d) { pf.elements.title.value = d.title; pf.elements.tag.value = d.tag; show(d.html); editing.post = d.edit; label(); } } catch {}
open();
})();
