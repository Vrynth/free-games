// Node 18+ ile çalışır: node fetch-free.mjs
import { writeFile } from "node:fs/promises";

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

const games = list.map((g) => ({
  title: g.title,
  type: g.type,
  shop: g.deal.shop.name,
  regular: g.deal.regular,
  expiry: g.deal.expiry,
  link: g.deal.url,
  page: `https://isthereanydeal.com/game/${g.slug}/info/`,
  assets: g.assets,
}));

await writeFile("data.json", JSON.stringify({ updated: new Date().toISOString(), games }, null, 2));
console.log(`${games.length} ücretsiz oyun kaydedildi.`);
