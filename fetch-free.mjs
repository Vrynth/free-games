// Node 18+ ile çalışır: node fetch-free.mjs
import { writeFile, readFile, mkdir, rm } from "node:fs/promises";

const key = process.env.ITAD_API_KEY;
if (!key) throw new Error("ITAD_API_KEY tanımlı değil");
const H = { "Content-Type": "application/json", "ITAD-API-Key": key };

const res = await fetch("https://api.isthereanydeal.com/deals/v2", {
  method: "POST",
  headers: H,
  body: JSON.stringify({
    country: "TR",
    limit: 200,
    sort: "-time",
    filter: { cut: { min: 100, max: 100 } }, // sadece %100 indirim
  }),
});
if (!res.ok) throw new Error(`ITAD hata: ${res.status} ${await res.text()}`);
const { list } = await res.json();
console.log("ASSETS ÖRNEĞİ:", JSON.stringify(list[0]?.assets));

// Bir nesnenin içindeki tüm http(s) adreslerini bulur (anahtar adı ne olursa olsun)
const urls = (o, out = []) => {
  if (typeof o === "string") { if (/^https?:\/\//.test(o)) out.push(o); }
  else if (o && typeof o === "object") for (const v of Object.values(o)) urls(v, out);
  return out;
};
const candidates = (a = {}) => {
  const pref = ["boxart", "banner600", "banner400", "banner300", "banner145"];
  return [...new Set([...pref.flatMap((k) => urls(a[k])), ...urls(a)])];
};

// Liste yanıtında görsel yoksa ITAD'in oyun bilgisi uç noktasından dene
async function infoAssets(id) {
  try {
    const r = await fetch(`https://api.isthereanydeal.com/games/info/v2?id=${id}`, { headers: H });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

await rm("images", { recursive: true, force: true });
await mkdir("images");

const PACK = /\b(pack|bundle|dlc|season pass|add-?on|expansion|soundtrack)\b/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function steamInfo(appid) {
  try {
    const r = await fetch(`https://store.steampowered.com/api/appdetails?appids=${appid}&l=english`);
    const d = (await r.json())[appid]?.data;
    return {
      cats: (d?.categories || []).map((c) => c.description.toLowerCase()),
      genres: (d?.genres || []).map((c) => c.description.toLowerCase()),
    };
  } catch { return { cats: [], genres: [] }; }
}

// Tür kuralları (sıra = panelde görünme önceliği; en fazla 2 tür gösterilir)
const GENRES = [
  ["Korku", /horror/],
  ["Roguelike", /rogue-?(like|lite)/],
  ["RPG", /\brpg\b|role-?playing|jrpg/],
  ["Strateji", /strategy|\b4x\b|tower defense|\brts\b|tactical/],
  ["Nişancı", /shooter|\bfps\b|\btps\b/],
  ["Dövüş", /fighting|beat 'em up/],
  ["Aksiyon", /\baction\b|hack and slash|souls-?like/],
  ["Macera", /adventure|point (&|and) click/],
  ["Platform", /platform(er)?\b/],
  ["Bulmaca", /puzzle/],
  ["Simülasyon", /simulation|\bsim\b|city builder|management|farming/],
  ["Yarış", /racing|driving/],
  ["Spor", /\bsports?\b|football|soccer|basketball/],
  ["Hayatta kalma", /survival/],
];

const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
async function steamSearch(title) {
  try {
    const r = await fetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(title)}&l=english&cc=us`);
    const j = await r.json();
    return j.items?.find((i) => norm(i.name) === norm(title))?.id || null;
  } catch { return null; }
}

// Epic'te (ITAD/Steam'de bilgisi olmayan) oyunlar için: Epic mağaza araması (en iyi çaba)
const EPIC_TAGS = { 1216: "Aksiyon", 1218: "Korku", 1117: "Macera", 1298: "Bulmaca", 1212: "Yarış", 1367: "RPG" };
async function epicLookup(title) {
  try {
    const query = `query s($k:String,$c:String!,$l:String){Catalog{searchStore(keywords:$k,country:$c,locale:$l,count:5){elements{title description tags{id}}}}}`;
    const r = await fetch("https://store.epicgames.com/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" },
      body: JSON.stringify({ query, variables: { k: title, c: "TR", l: "en-US" } }),
    });
    const j = await r.json();
    return j.data?.Catalog?.searchStore?.elements?.find((e) => norm(e.title) === norm(title)) || null;
  } catch { return null; }
}

// Elle düzeltme: turler.json içine { "Oyun Adı": ["Nişancı", "Tek kişilik"] } yazılır
let overrides = {};
try { overrides = JSON.parse(await readFile("turler.json", "utf8")); } catch {}

const games = [];
let saved = 0;
for (const g of list.slice(0, 25)) {
  const pack = g.type === "dlc" || PACK.test(g.title);
  let urlList = candidates(g.assets);
  let info = null;
  if (!pack || !urlList.length) info = await infoAssets(g.id);
  if (!urlList.length && info) {
    urlList = candidates(info.assets);
    if (info.appid) urlList.push(`https://cdn.cloudflare.steamstatic.com/steam/apps/${info.appid}/header.jpg`);
  }
  let image = null;
  for (const u of urlList) {
    try {
      const r = await fetch(u);
      const ct = r.headers.get("content-type") || "";
      if (!r.ok || !ct.startsWith("image/")) { console.log("görsel alınamadı:", g.title, r.status, ct); continue; }
      const ext = ct.includes("png") ? "png" : ct.includes("webp") ? "webp" : "jpg";
      const buf = Buffer.from(await r.arrayBuffer());
      await writeFile(`images/${g.slug}.${ext}`, buf);
      image = `data:${ct.split(";")[0]};base64,${buf.toString("base64")}`;
      saved++;
      break;
    } catch (e) { console.log("hata:", g.title, e.message); }
  }
  if (!image) console.log("GÖRSEL YOK:", g.title, JSON.stringify(g.assets));

  // Tür bilgisi: ITAD etiketleri + Steam kategorileri/türleri (pack'lerde yok)
  let genres = [], single = false, multi = false, appid = info?.appid || null;
  if (!pack) {
    const hay = (info?.tags || []).map((t) => t.toLowerCase());
    appid = appid || (await steamSearch(g.title));
    let cats = [];
    if (appid) {
      const st = await steamInfo(appid);
      cats = st.cats;
      hay.push(...st.genres);
      await sleep(250);
    }
    genres = GENRES.filter(([, re]) => hay.some((t) => re.test(t))).map(([n]) => n);
    single = [...hay, ...cats].some((t) => /single-?player/.test(t));
    multi = [...hay, ...cats].some((t) => /multi-?player|co-?op|pvp|mmo/.test(t));
  }
  let epic = "-";
  if (!pack && !genres.length) {
    const el = await epicLookup(g.title);
    epic = el ? "bulundu" : "yok";
    if (el) {
      const text = `${el.title} ${el.description || ""}`.toLowerCase();
      const names = [...(el.tags || []).map((t) => EPIC_TAGS[t.id]).filter(Boolean), ...GENRES.filter(([, re]) => re.test(text)).map(([n]) => n)];
      const order = (n) => GENRES.findIndex(([x]) => x === n);
      genres = [...new Set(names)].sort((x, y) => order(x) - order(y));
      single ||= /single-?player/.test(text);
      multi ||= /multi-?player|co-?op|pvp|\bmmo/.test(text);
    }
  }
  const ov = Object.entries(overrides).find(([k]) => norm(k) === norm(g.title))?.[1];
  const labels = ov ? [...ov] : pack ? ["Pack"] : [...genres.slice(0, 2), single && "Tek kişilik", multi && "Çok oyunculu"].filter(Boolean);
  const has = (x) => labels.includes(x);
  const mood = pack ? "genel" : has("Korku") ? "korku" : has("Tek kişilik") ? "tekli" : has("Çok oyunculu") ? "coklu" : "genel";
  console.log("TÜR:", g.title, "→", labels.join(" / ") || "bilinmiyor", `(müzik: ${mood}) | elle:${ov ? "evet" : "-"} epic:${epic} tip:${g.type} appid:${appid ?? "-"} etiket:${(info?.tags || []).join(",") || "-"}`);

  games.push({
    title: g.title, type: g.type, shop: g.deal.shop.name,
    regular: g.deal.regular, expiry: g.deal.expiry,
    link: g.deal.url, page: `https://isthereanydeal.com/game/${g.slug}/info/`, image,
    pack, labels, mood,
  });
}

await writeFile("data.json", JSON.stringify({ updated: new Date().toISOString(), games }, null, 2));
console.log(`${games.length} oyun kaydedildi, ${saved} görsel indirildi.`);
