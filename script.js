const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const AWARDS = {video:"Best Short Film", male:"Best Actor", female:"Best Actress"};
const app = document.getElementById("app");
let last = "";

const el = (tag, props={}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(Boolean)); return n;
};
let voter = localStorage.getItem("voter");
if (!voter) localStorage.setItem("voter", voter = crypto.randomUUID());

function card(e, {auto, action}={}) {
  const media = e.category === "video"
    ? el("video", {src:e.media_url, loop:true, muted:true, autoplay:!!auto, controls:true, playsInline:true, preload:"metadata"})
    : el("div", {className:"pair"},
        el("img", {src:e.media_url, alt:e.name}),
        el("img", {src:e.character_url, alt:e.name + "’s character"}));
  return el("figure", {}, media, el("figcaption", {textContent:e.name}), action);
}
const section = (title, list, opts) => list.length ? el("section", {},
  el("h2", {textContent:title}),
  el("div", {className:"grid"}, ...list.map(e => card(e, opts(e))))) : null;

async function load() {
  const {data:{session}} = await db.auth.getSession();
  const [s, e] = await Promise.all([
    db.from("state").select().single(),
    db.from("entries").select().order("created_at")]);
  if (s.error || e.error) throw (s.error || e.error);
  let votes = [];
  if (session) votes = (await db.from("votes").select().limit(1000)).data || [];
  return {state:s.data, entries:e.data, votes, session};
}

// Slides: title, contenders 1..n, vote QR, all entries, countdown, result
const slides = (c, entries) => ["title", ...entries.filter(e => e.category === c).map((_,i) => String(i+1)), "vote", "all", "count", "result"];
const where = state => (state.reveal || ":").split(":");
async function go(cat, slide) {
  const phase = ["vote","all","count"].includes(slide) ? "vote" : slide === "result" ? "result" : "show";
  check(await db.from("state").update({phase, reveal:cat + ":" + slide}).eq("id",1));
}
function move(d, {state, entries}) {
  const all = Object.keys(AWARDS).flatMap(c => slides(c, entries).map(s => c + ":" + s))
    .filter(x => d > 0 || !x.endsWith(":count"));
  if (d > 0 && state.reveal?.endsWith(":count")) return;
  let i = all.indexOf(state.reveal);
  if (i < 0 && d < 0) i = all.indexOf(state.reveal?.replace("count","all")) + 1;
  const next = all[Math.max(0, Math.min(all.length-1, i+d))];
  go(...next.split(":"));
}
let timers = [], started = false, current;
const later = (fn, sec) => timers.push(setTimeout(fn, sec*1000));
const play = v => v.play().catch(() => { v.muted = true; v.play(); });
const qrCode = size => { const q = el("div", {id:"qr"});
  new QRCode(q, {text:location.href.split("#")[0] + "#vote", width:size, height:size}); return q; };

function screen({state, entries, votes, session}) {
  if (!started) return [el("h1", {textContent:"The Xmas Oscars"}),
    el("div", {className:"row"}, el("button", {textContent:"Start the show", onclick:() => {
      started = true; document.documentElement.requestFullscreen?.(); last = ""; tick(); }}))];
  const [cat, slide] = where(state);
  const list = entries.filter(e => e.category === cat);
  const box = el("div", {className:"slide"});
  const show = (...n) => box.replaceChildren(...n);
  const h = (t, big) => el(big ? "h1" : "h2", {textContent:t});
  const grid = items => el("div", {className:"grid lineup"}, ...items.map(e => card(e, {auto:true})));
  if (!cat) show(h("The Xmas Oscars", true), qrCode(200));
  else if (slide === "title") show(h(AWARDS[cat], true));
  else if (slide === "vote") show(h("Vote now: " + AWARDS[cat], true), qrCode(340));
  else if (slide === "all") show(h(AWARDS[cat]), grid(list), qrCode(150));
  else if (slide === "count") {
    const num = el("div", {className:"big"});
    show(h("Voting closes in"), num, qrCode(180));
    for (let i = 0; i < 10; i++) later(() => num.textContent = 10-i, i);
    later(() => session ? go(cat, "result") : show(h("Sign in at #host on this notebook")), 10);
  } else if (slide === "result") {
    const count = e => votes.filter(v => v.entry_id === e.id).length;
    const top = Math.max(0, ...list.map(count));
    show(h("And the Oscar goes to…", true), el("div", {className:"big drum", textContent:"🥁"}));
    later(() => {
      if (!top) return show(h("No votes yet"));
      const won = list.filter(e => count(e) === top);
      const name = el("h1", {className:"name", textContent:won.map(e => e.name).join(" and ")});
      const cards = won.map(e => {
        const c = card(e);
        return el("div", {className:"winner later"}, c);
      });
      show(h(AWARDS[cat]), name, ...cards);
      later(() => cards.forEach(c => {
        c.classList.add("appear");
        const v = c.querySelector("video");
        if (v) { v.muted = false; play(v); }
      }), 1.2);
    }, 5);
  } else {
    const e = list[slide-1];
    if (!e) return [box];
    show(el("div", {className:"big reel", textContent:slide}));
    later(() => {
      const c = card(e);
      show(h(AWARDS[cat] + " contender " + slide), el("div", {className:"winner"}, c));
      const v = c.querySelector("video");
      if (v) { v.muted = false; v.loop = false; play(v); return; }
      const character = c.querySelectorAll("img")[1];
      character.style.opacity = 0;
      later(() => character.style.opacity = 1, 3);
    }, 2.5);
  }
  return [box];
}

// Guest phone
function vote({state, entries}) {
  const [cat] = where(state);
  if (state.phase !== "vote")
    return [el("h1", {textContent:"Xmas Oscars"}), el("h2", {textContent:"Watch the big screen. Voting opens here."})];
  const key = `pick-${state.round}-${cat}`, pick = localStorage.getItem(key);
  if (pick) return [el("div", {className:"slide"}, el("h1", {textContent:"You voted! 🎄"}))];
  return [el("h1", {textContent:AWARDS[cat]}), section("", entries.filter(e => e.category === cat), e => {
    const b = el("button", {textContent:"Vote for " + e.name});
    b.onclick = async () => {
      b.disabled = true;
      const {error} = await db.from("votes").insert({voter, category:cat, entry_id:e.id});
      if (error && error.code !== "23505") { b.disabled = false; return alert("Vote not saved: " + error.message); }
      localStorage.setItem(key, error ? "earlier" : e.id); last = ""; tick();
    };
    return {action:b};
  })];
}
onkeydown = e => {
  if (!started || location.hash || !current?.session) return;
  if (["ArrowRight","PageDown"].includes(e.key)) move(1, current);
  if (["ArrowLeft","PageUp"].includes(e.key)) move(-1, current);
};

// Host: upload and run the show
const check = ({error}) => { if (error) alert(error.message); last = ""; tick(); };
// Resize photos to 1600px JPEG before upload; videos go as they are
async function shrink(file) {
  if (!file.type.startsWith("image/")) return file;
  try {
    const img = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = el("canvas", {width:img.width * k, height:img.height * k});
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, "image/jpeg", .82));
    return blob && blob.size < file.size ? new File([blob], "photo.jpg", {type:"image/jpeg"}) : file;
  } catch { return file; }
}
async function upload(original) {
  const file = await shrink(original);
  const path = crypto.randomUUID() + "." + file.name.split(".").pop();
  const {error} = await db.storage.from("media").upload(path, file, {cacheControl:"86400"});
  if (error) throw error;
  return db.storage.from("media").getPublicUrl(path).data.publicUrl;
}
function host({state, entries, votes, session}) {
  if (!session) {
    const email = el("input", {type:"email", placeholder:"Host email", required:true});
    const pass = el("input", {type:"password", placeholder:"Password", required:true});
    const f = el("form", {}, email, pass, el("button", {textContent:"Sign in"}));
    f.onsubmit = async ev => { ev.preventDefault();
      check(await db.auth.signInWithPassword({email:email.value, password:pass.value})); };
    return [el("h1", {textContent:"Host"}), f];
  }
  const cat = el("select", {}, ...Object.entries(AWARDS).map(([v,t]) => el("option", {value:v, textContent:t})));
  const name = el("input", {placeholder:"Name", required:true});
  const main = el("input", {type:"file", accept:"video/*", required:true});
  const chr = el("input", {type:"file", accept:"image/*"});
  const chrLabel = el("label", {hidden:true}, "Character picture ", chr);
  const mainText = el("span", {textContent:"Glambot video "});
  cat.onchange = () => {
    const isVideo = cat.value === "video";
    main.value = ""; main.accept = isVideo ? "video/*" : "image/*";
    mainText.textContent = isVideo ? "Glambot video " : "Guest photo ";
    chrLabel.hidden = isVideo; chr.required = !isVideo;
  };
  const save = el("button", {textContent:"Upload"});
  const f = el("form", {}, cat, name, el("label", {}, mainText, main), chrLabel, save);
  f.onsubmit = async ev => {
    ev.preventDefault(); save.disabled = true; save.textContent = "Uploading…";
    try {
      const [media_url, character_url] = await Promise.all([
        upload(main.files[0]), cat.value === "video" ? null : upload(chr.files[0])]);
      const row = {category:cat.value, name:name.value, media_url, character_url};
      check(await db.from("entries").insert(row));
    } catch (err) { alert("Upload failed: " + err.message); save.disabled = false; save.textContent = "Upload"; }
  };
  const [now, slide] = where(state);
  const btn = (textContent, onclick) => el("button", {textContent, onclick});
  const controls = el("div", {className:"row"},
    btn("Back", () => move(-1, {state, entries})),
    btn(slide === "all" ? "Close voting" : "Next", () => move(1, {state, entries})),
    ...Object.entries(AWARDS).map(([c,t]) => btn("Start " + t, () => go(c, "title"))),
    btn("Clear all votes", async () => {
      if (!confirm("Delete every vote?")) return;
      await db.from("votes").delete().not("voter","is",null);
      check(await db.from("state").update({round:state.round+1, phase:"show", reveal:null}).eq("id",1));
    }));
  const rows = entries.map(e => el("div", {className:"row"},
    el("span", {textContent:`${AWARDS[e.category]}: ${e.name} (${votes.filter(v => v.entry_id === e.id).length} votes)`}),
    el("button", {textContent:"Delete", onclick:async () => {
      if (confirm("Delete " + e.name + "?")) check(await db.from("entries").delete().eq("id", e.id)); }})));
  return [el("h1", {textContent:"Run the show"}), controls,
    el("p", {textContent:"On screen: " + (now ? AWARDS[now] + ", " + slide : "welcome")}), f, ...rows];
}

// Check every second, redraw only on change so videos don’t restart
let busy = false;
async function tick() {
  if (busy) return;
  busy = true;
  try {
    const d = current = await load();
    const view = location.hash === "#vote" ? vote : location.hash === "#host" ? host : screen;
    const sig = JSON.stringify([location.hash, d.state, d.entries, view === host && d.votes.length, !!d.session]);
    const typing = view === host && [...app.querySelectorAll("form input")].some(i => i.value);
    if (sig === last || (typing && last)) return;
    last = sig;
    timers.forEach(clearTimeout); timers = [];
    app.replaceChildren(...view(d).filter(Boolean));
  } catch (err) {
    app.textContent = "Can’t reach the database: " + err.message; last = "";
  } finally { busy = false; }
}
onhashchange = () => { app.replaceChildren(); last = ""; tick(); };
tick(); setInterval(tick, 1000);