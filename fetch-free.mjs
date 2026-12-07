// Node 18+ ile çalışır: node fetch-free.mjs
import { writeFile, mkdir, rm } from "node:fs/promises";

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

const games = [];
let saved = 0;
for (const g of list.slice(0, 25)) {
  let urlList = candidates(g.assets);
  if (!urlList.length) {
    const info = await infoAssets(g.id);
    urlList = candidates(info?.assets);
    if (info?.appid) urlList.push(`https://cdn.cloudflare.steamstatic.com/steam/apps/${info.appid}/header.jpg`);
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
      // Görseli data.json'un içine gömüyoruz: ayrı dosya/klasör commit'i gerekmesin
      image = `data:${ct.split(";")[0]};base64,${buf.toString("base64")}`;
      saved++;
      break;
    } catch (e) { console.log("hata:", g.title, e.message); }
  }
  if (!image) console.log("GÖRSEL YOK:", g.title, JSON.stringify(g.assets));
  games.push({
    title: g.title, type: g.type, shop: g.deal.shop.name,
    regular: g.deal.regular, expiry: g.deal.expiry,
    link: g.deal.url, page: `https://isthereanydeal.com/game/${g.slug}/info/`, image,
  });
}

await writeFile("data.json", JSON.stringify({ updated: new Date().toISOString(), games }, null, 2));
console.log(`${games.length} oyun kaydedildi, ${saved} görsel indirildi.`);
