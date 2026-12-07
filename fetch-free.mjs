// Node 18+ ile çalışır: node fetch-free.mjs
import { writeFile, mkdir, rm } from "node:fs/promises";

const key = process.env.ITAD_API_KEY;
if (!key) throw new Error("ITAD_API_KEY tanımlı değil");

const res = await fetch("https://api.isthereanydeal.com/deals/v2", {
  method: "POST",
  headers: { "Content-Type": "application/json", "ITAD-API-Key": key },
  body: JSON.stringify({
    country: "TR",
    limit: 200,
    sort: "-time",
    filter: { cut: { min: 100, max: 100 } }, // sadece %100 indirim
  }),
});
if (!res.ok) throw new Error(`ITAD hata: ${res.status} ${await res.text()}`);
const { list } = await res.json();

await rm("images", { recursive: true, force: true });
await mkdir("images");
const pick = (a = {}) => {
  const v = a.banner600 || a.banner400 || a.boxart || a.banner300 || a.banner145;
  return typeof v === "string" ? v : v?.url;
};

const games = [];
for (const g of list.slice(0, 25)) {
  let image = null;
  try {
    const r = await fetch(pick(g.assets));
    if (r.ok) {
      const ext = (r.headers.get("content-type") || "").includes("png") ? "png" : "jpg";
      image = `images/${g.slug}.${ext}`;
      await writeFile(image, Buffer.from(await r.arrayBuffer()));
    }
  } catch {}
  games.push({
    title: g.title, type: g.type, shop: g.deal.shop.name,
    regular: g.deal.regular, expiry: g.deal.expiry,
    link: g.deal.url, page: `https://isthereanydeal.com/game/${g.slug}/info/`, image,
  });
}

await writeFile("data.json", JSON.stringify({ updated: new Date().toISOString(), games }, null, 2));
console.log(`${games.length} ücretsiz oyun kaydedildi.`);
