import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = "https://rtfongivmxcfuzehuuto.supabase.co/rest/v1/";
const SUPABASE_ANON_KEY = "sb_publishable_W321ZqLVUUAQPUlcdhB76Q_VdlZA5XN";



const form = document.getElementById("note-form");
const input = document.getElementById("note-input");
const list = document.getElementById("notes-list");



const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const AWARDS = {video:"Best glambot", male:"Best dressed male", female:"Best dressed female"};
const app = document.getElementById("app");
let last = "";

const el = (tag, props={}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(Boolean)); return n;
};
let voter = localStorage.getItem("voter");
if (!voter) localStorage.setItem("voter", voter = crypto.randomUUID());
const mine = () => JSON.parse(localStorage.getItem("picks") || "{}");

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

// Big screen (TV or projector)
function screen({state, entries, votes, session}) {
  const nodes = [el("h1", {textContent:"The Xmas Oscars"})];
  if (state.phase === "result") {
    const cat = state.reveal;
    const count = id => votes.filter(v => v.entry_id === id).length;
    const list = entries.filter(e => e.category === cat);
    const top = Math.max(0, ...list.map(e => count(e.id)));
    nodes.push(el("h2", {textContent:AWARDS[cat] + " goes to…"}));
    if (!session) nodes.push(el("p", {textContent:"Sign in at #host on this screen to show winners."}));
    else if (!top) nodes.push(el("p", {textContent:"No votes yet for this award."}));
    else list.filter(e => count(e.id) === top).forEach(w =>
      nodes.push(el("div", {className:"winner"}, card(w, {auto:true}))));
    return nodes;
  }
  const qr = el("div", {id:"qr"});
  new QRCode(qr, {text:location.href.split("#")[0] + "#vote", width:220, height:220});
  nodes.push(el("h2", {textContent:state.phase === "vote" ? "Voting is open. Scan to vote" : "Scan to join the voting"}), qr);
  for (const c in AWARDS)
    nodes.push(section(AWARDS[c], entries.filter(e => e.category === c), () => ({auto:true})));
  return nodes;
}

// Guest phone
function vote({state, entries}) {
  const nodes = [el("h1", {textContent:"Cast your votes"})];
  if (state.phase !== "vote")
    return [...nodes, el("h2", {textContent:state.phase === "result" ? "Watch the big screen" : "Voting hasn’t opened yet"})];
  const picks = mine();
  for (const c in AWARDS)
    nodes.push(section(AWARDS[c], entries.filter(e => e.category === c), e => {
      const chosen = picks[c] === e.id;
      const b = el("button", {textContent:chosen ? "Your vote" : "Vote for " + e.name, disabled:!!picks[c]});
      b.onclick = async () => {
        b.disabled = true;
        const {error} = await db.from("votes").insert({voter, category:c, entry_id:e.id});
        if (error && error.code !== "23505") { b.disabled = false; return alert("Vote not saved: " + error.message); }
        localStorage.setItem("picks", JSON.stringify({...mine(), [c]: error ? "earlier" : e.id}));
        last = ""; tick();
      };
      return {action:b};
    }));
  return nodes;
}

// Host: upload and run the show
const check = ({error}) => { if (error) alert(error.message); last = ""; tick(); };
async function upload(file) {
  const path = crypto.randomUUID() + "." + file.name.split(".").pop();
  const {error} = await db.storage.from("media").upload(path, file);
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
      const row = {category:cat.value, name:name.value, media_url:await upload(main.files[0]),
        character_url:cat.value === "video" ? null : await upload(chr.files[0])};
      check(await db.from("entries").insert(row));
    } catch (err) { alert("Upload failed: " + err.message); save.disabled = false; save.textContent = "Upload"; }
  };
  const step = (label, phase, reveal=null) => el("button", {textContent:label,
    onclick:async () => check(await db.from("state").update({phase, reveal}).eq("id",1))});
  const controls = el("div", {className:"row"},
    step("Show entries","show"), step("Open voting","vote"), step("Close voting","show"),
    ...Object.entries(AWARDS).map(([c,t]) => step("Reveal " + t.toLowerCase(), "result", c)),
    el("button", {textContent:"Clear all votes", onclick:async () => {
      if (confirm("Delete every vote?")) check(await db.from("votes").delete().not("voter","is",null)); }}));
  const rows = entries.map(e => el("div", {className:"row"},
    el("span", {textContent:`${AWARDS[e.category]}: ${e.name} (${votes.filter(v => v.entry_id === e.id).length} votes)`}),
    el("button", {textContent:"Delete", onclick:async () => {
      if (confirm("Delete " + e.name + "?")) check(await db.from("entries").delete().eq("id", e.id)); }})));
  return [el("h1", {textContent:"Run the show"}), controls,
    el("p", {textContent:"Now: " + state.phase + (state.reveal ? " " + state.reveal : "")}), f, ...rows];
}

// Refresh every 3s, redraw only on change so videos don’t restart
async function tick() {
  try {
    const d = await load();
    const view = location.hash === "#vote" ? vote : location.hash === "#host" ? host : screen;
    const counts = view === host || d.state.phase === "result" ? d.votes.length : 0;
    const sig = JSON.stringify([location.hash, d.state, d.entries, counts, !!d.session]);
    if (sig === last) return;
    // don’t wipe a half-filled upload form when a vote arrives
    if (view === host && app.querySelector("input[type=file]") && [...app.querySelectorAll("form input")].some(i => i.value) && last) return;
    last = sig;
    app.replaceChildren(...view(d).filter(Boolean));
  } catch (err) {
    app.textContent = "Can’t reach the database. Check the URL and key in index.html. " + err.message;
    last = "";
  }
}
onhashchange = () => { app.replaceChildren(); last = ""; tick(); };
tick(); setInterval(tick, 3000);