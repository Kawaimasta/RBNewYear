const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const AWARDS = {video:T.award_video, male:T.award_male, female:T.award_female};
const app = document.getElementById("app");
let last = "";

const el = (tag, props={}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(Boolean)); return n;
};
let voter = localStorage.getItem("voter");
if (!voter) localStorage.setItem("voter", voter = crypto.randomUUID());

function card(e, {auto, action}={}) {
  const phone = location.hash === "#vote";
  const media = e.category === "video"
    ? phone ? (e.character_url ? el("img", {className:"thumb", src:e.character_url, alt:e.name}) : el("div"))
    : el("video", {src:e.media_url, loop:true, muted:true, autoplay:!!auto, controls:true, playsInline:true, preload:"metadata"})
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
  const tickets = session ? (await db.from("tickets").select().order("id").limit(2000)).data || [] : [];
  return {state:s.data, entries:e.data, votes, tickets, session};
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
  if (!started) return [el("h1", {textContent:T.title}),
    el("div", {className:"row"}, el("button", {textContent:T.start, onclick:() => {
      started = true; document.documentElement.requestFullscreen?.(); last = ""; tick(); }}))];
  const [cat, slide] = where(state);
  if (cat === "lottery" || cat === "super") return lottery(cat, slide);
  const list = entries.filter(e => e.category === cat);
  const box = el("div", {className:"slide"});
  const show = (...n) => box.replaceChildren(...n);
  const h = (t, big) => el(big ? "h1" : "h2", {textContent:t});
  const grid = items => el("div", {className:"grid lineup"}, ...items.map(e => card(e, {auto:true})));
  if (!cat) show(h(T.title, true), qrCode(200));
  else if (slide === "title") show(h(AWARDS[cat], true));
  else if (slide === "vote") show(h(T.vote_now + AWARDS[cat], true), qrCode(340));
  else if (slide === "all") show(h(AWARDS[cat]), grid(list), qrCode(150));
  else if (slide === "count") {
    const num = el("div", {className:"big"});
    show(h(T.closes_in), num, qrCode(180));
    for (let i = 0; i < 10; i++) later(() => num.textContent = 10-i, i);
    later(() => session ? go(cat, "result") : show(h(T.sign_in_note)), 10);
  } else if (slide === "result") {
    const count = e => votes.filter(v => v.entry_id === e.id).length;
    const top = Math.max(0, ...list.map(count));
    show(h(T.oscar_goes, true), el("div", {className:"big drum", textContent:"🥁"}));
    later(() => {
      if (!top) return show(h(T.no_votes));
      const won = list.filter(e => count(e) === top);
      const name = el("h1", {className:"name", textContent:won.map(e => e.name).join(T.and)});
      const cards = won.map(e => {
        const c = card(e);
        return el("div", {className:"winner later"}, c);
      });
      show(h(AWARDS[cat]), name, ...cards);
      later(() => cards.forEach(c => {
        c.classList.add("appear");
        const v = c.querySelector("video");
        if (v) { v.muted = false; play(v); }
      }), 3);
    }, 5);
  } else {
    const e = list[slide-1];
    if (!e) return [box];
    show(el("div", {className:"big reel", textContent:slide}));
    later(() => {
      const c = card(e);
      show(h(AWARDS[cat] + " · " + T.contender + " " + slide), el("div", {className:"winner"}, c));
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
    return [el("h1", {textContent:T.title}), el("h2", {textContent:T.phone_wait})];
  const key = `pick-${state.round}-${cat}`, pick = localStorage.getItem(key);
  if (pick) return [el("div", {className:"slide"}, el("h1", {textContent:T.voted}))];
  return [el("h1", {textContent:AWARDS[cat]}), section("", entries.filter(e => e.category === cat), e => {
    const b = el("button", {textContent:T.vote_for + e.name});
    b.onclick = async () => {
      b.disabled = true;
      const {error} = await db.from("votes").insert({voter, category:cat, entry_id:e.id});
      if (error && error.code !== "23505") { b.disabled = false; return alert(T.vote_failed + error.message); }
      localStorage.setItem(key, error ? "earlier" : e.id); last = ""; tick();
    };
    return {action:b};
  })];
}
onkeydown = e => {
  if (!started || location.hash || !current?.session) return;
  const [mode] = where(current.state);
  if (mode === "lottery" || mode === "super") {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); draw(mode, current.tickets); }
    return;
  }
  if (["ArrowRight","PageDown"].includes(e.key)) move(1, current);
  if (["ArrowLeft","PageUp"].includes(e.key)) move(-1, current);
};

// Lucky draw (5-digit employee IDs) and super prize
let ac;
const beep = (f, d=.12) => { try {
  ac ??= new AudioContext(); const o = ac.createOscillator(), g = ac.createGain();
  o.frequency.value = f; o.connect(g); g.connect(ac.destination);
  g.gain.setValueAtTime(.2, ac.currentTime); g.gain.exponentialRampToValueAtTime(.001, ac.currentTime + d);
  o.start(); o.stop(ac.currentTime + d); } catch {} };
function confetti(n) {
  for (let i = 0; i < n; i++) {
    const p = el("i", {className:"conf"});
    p.style.cssText = `left:${Math.random()*100}vw;background:hsl(${Math.random()*360} 90% 60%);` +
      `width:${6+Math.random()*8}px;height:${10+Math.random()*12}px;` +
      `animation-duration:${2+Math.random()*3}s;animation-delay:${Math.random()*.8}s`;
    document.body.append(p); setTimeout(() => p.remove(), 6500);
  }
}
function lottery(kind, id) {
  const sup = kind === "super";
  const box = el("div", {className:"slide lot" + (sup ? " super" : "")});
  const head = el("h1", {textContent:sup ? T.super_prize : T.lucky});
  const reels = [0,1,2,3,4].map(() => el("div", {className:"reel5", textContent:"?"}));
  const note = el("h2", {textContent:T.emp_id});
  box.append(head, note, el("div", {className:"row digits"}, ...reels));
  if (id === "idle") return [box];
  reels.forEach(r => r.classList.add("spin"));
  if (sup) { box.classList.add("shake"); beep(120, 1); }
  timers.push(setInterval(() => reels.forEach(r => {
    if (r.classList.contains("spin")) r.textContent = Math.floor(Math.random() * 10); }), 40));
  const start = sup ? 4 : 2.5, gap = sup ? 1.3 : .8;
  reels.forEach((r, i) => later(() => {
    r.textContent = id[i]; r.classList.remove("spin"); r.classList.add("lock"); beep(300 + i * 110);
  }, start + i * gap + (sup && i === 4 ? 1.5 : 0)));
  later(() => {
    box.classList.remove("shake"); box.classList.add("won");
    note.textContent = T.congrats; note.className = "name";
    confetti(sup ? 220 : 90);
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, .3), i * 140));
    if (sup) box.append(el("div", {className:"flash"}));
  }, start + 4 * gap + (sup ? 1.5 : 0) + .6);
  return [box];
}
async function draw(kind, tickets) {
  const pool = tickets.filter(t => !t.prize);
  if (!pool.length) return alert(T.no_ids_left);
  const pick = pool[crypto.getRandomValues(new Uint32Array(1))[0] % pool.length];
  const u = await db.from("tickets").update({prize:kind, drawn_at:new Date().toISOString()}).eq("id", pick.id);
  if (u.error) return alert(u.error.message);
  go(kind, pick.id);
}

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
// Grab one frame of a video to use as its phone thumbnail (null if the browser can’t read it)
function thumbnail(file) {
  return new Promise(done => {
    const v = el("video", {muted:true, playsInline:true, preload:"auto"});
    const url = URL.createObjectURL(file);
    const finish = x => { clearTimeout(t); URL.revokeObjectURL(url); done(x); };
    const t = setTimeout(() => finish(null), 8000);
    v.onerror = () => finish(null);
    v.onloadeddata = () => v.currentTime = Math.min(1, v.duration / 2);
    v.onseeked = () => {
      const k = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight));
      const c = el("canvas", {width:v.videoWidth * k, height:v.videoHeight * k});
      c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
      c.toBlob(b => finish(b && new File([b], "thumb.jpg", {type:"image/jpeg"})), "image/jpeg", .8);
    };
    v.src = url;
  });
}
async function upload(original) {
  const file = await shrink(original);
  const path = crypto.randomUUID() + "." + file.name.split(".").pop();
  const {error} = await db.storage.from("media").upload(path, file, {cacheControl:"86400"});
  if (error) throw error;
  return db.storage.from("media").getPublicUrl(path).data.publicUrl;
}
function host({state, entries, votes, tickets, session}) {
  if (!session) {
    const email = el("input", {type:"email", placeholder:T.email, required:true});
    const pass = el("input", {type:"password", placeholder:T.password, required:true});
    const f = el("form", {}, email, pass, el("button", {textContent:T.sign_in}));
    f.onsubmit = async ev => { ev.preventDefault();
      check(await db.auth.signInWithPassword({email:email.value, password:pass.value})); };
    return [el("h1", {textContent:T.host_title}), f];
  }
  const cat = el("select", {}, ...Object.entries(AWARDS).map(([v,t]) => el("option", {value:v, textContent:t})));
  const name = el("input", {placeholder:T.name, required:true});
  const main = el("input", {type:"file", accept:"video/*", required:true});
  const chr = el("input", {type:"file", accept:"image/*"});
  const chrLabel = el("label", {hidden:true}, T.character, chr);
  const mainText = el("span", {textContent:T.glambot});
  cat.onchange = () => {
    const isVideo = cat.value === "video";
    main.value = ""; main.accept = isVideo ? "video/*" : "image/*";
    mainText.textContent = isVideo ? T.glambot : T.guest_photo;
    chrLabel.hidden = isVideo; chr.required = !isVideo;
  };
  const save = el("button", {textContent:T.upload});
  const f = el("form", {}, cat, name, el("label", {}, mainText, main), chrLabel, save);
  f.onsubmit = async ev => {
    ev.preventDefault(); save.disabled = true; save.textContent = T.uploading;
    try {
      const [media_url, character_url] = await Promise.all([
        upload(main.files[0]),
        cat.value === "video" ? thumbnail(main.files[0]).then(t => t && upload(t)) : upload(chr.files[0])]);
      const row = {category:cat.value, name:name.value, media_url, character_url};
      check(await db.from("entries").insert(row));
    } catch (err) { alert(T.upload_failed + err.message); save.disabled = false; save.textContent = T.upload; }
  };
  const [now, slide] = where(state);
  const btn = (textContent, onclick) => el("button", {textContent, onclick});
  const controls = el("div", {className:"row"},
    btn(T.back, () => move(-1, {state, entries})),
    btn(slide === "all" ? T.close_voting : T.next, () => move(1, {state, entries})),
    ...Object.entries(AWARDS).map(([c,t]) => btn(T.start_award + t, () => go(c, "title"))),
    btn(T.clear_votes, async () => {
      if (!confirm(T.confirm_clear_votes)) return;
      await db.from("votes").delete().not("voter","is",null);
      check(await db.from("state").update({round:state.round+1, phase:"show", reveal:null}).eq("id",1));
    }));
  const ids = el("textarea", {rows:3, placeholder:T.ids_placeholder});
  const left = tickets.filter(t => !t.prize).length;
  const lot = el("section", {},
    el("h2", {textContent:T.lucky}),
    el("p", {textContent:T.ids_status(tickets.length, tickets.length - left, left)}), ids,
    el("div", {className:"row"},
      btn(T.add_ids, async () => {
        const list = [...new Set(ids.value.match(/\b\d{5}\b/g) || [])];
        if (!list.length) return alert(T.no_ids_found);
        const r = await db.from("tickets").upsert(list.map(id => ({id})), {onConflict:"id", ignoreDuplicates:true});
        ids.value = ""; check(r); }),
      btn(T.lucky_screen, () => go("lottery", "idle")), btn(T.draw_lucky, () => draw("lottery", tickets)),
      btn(T.super_screen, () => go("super", "idle")), btn(T.draw_super, () => draw("super", tickets)),
      btn(T.clear_ids, async () => { if (confirm(T.confirm_clear_ids(tickets.length)))
        check(await db.from("tickets").delete().not("id","is",null)); }),
      btn(T.reset_draws, async () => { if (confirm(T.confirm_reset))
        check(await db.from("tickets").update({prize:null, drawn_at:null}).not("prize","is",null)); })));
  const rows = entries.map(e => el("div", {className:"row"},
    el("span", {textContent:`${AWARDS[e.category]}: ${e.name} (${votes.filter(v => v.entry_id === e.id).length} ${T.votes_word})`}),
    el("button", {textContent:T.delete, onclick:async () => {
      if (confirm(T.confirm_delete(e.name))) check(await db.from("entries").delete().eq("id", e.id)); }})));
  return [el("h1", {textContent:T.run_show}), controls, lot,
    el("p", {textContent:T.on_screen + (now ? (AWARDS[now] || (now === "super" ? T.super_prize : T.lucky)) + ", " + slide : T.welcome)}), f, ...rows];
}

// Check every second, redraw only on change so videos don’t restart
let busy = false;
async function tick() {
  if (busy) return;
  busy = true;
  try {
    const d = current = await load();
    const view = location.hash === "#vote" ? vote : location.hash === "#host" ? host : screen;
    const sig = JSON.stringify([location.hash, d.state, d.entries, view === host && [d.votes.length, d.tickets], !!d.session]);
    const typing = view === host && [...app.querySelectorAll("form input")].some(i => i.value);
    if (sig === last || (typing && last)) return;
    last = sig;
    timers.forEach(clearTimeout); timers = [];
    app.replaceChildren(...view(d).filter(Boolean));
  } catch (err) {
    app.textContent = T.db_error + err.message; last = "";
  } finally { busy = false; }
}
onhashchange = () => { app.replaceChildren(); last = ""; tick(); };
tick(); setInterval(tick, location.hash === "#vote" ? 3000 : 1000);