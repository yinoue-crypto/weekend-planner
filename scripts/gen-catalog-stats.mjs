// data/catalog-stats.json を生成する（ビルド前に実行）。
// クライアントは件数表示のためだけに 600KB の OSM シードを抱えていたので、
// 件数はここで数えて小さな JSON に落とす。
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

function countPlaces(file) {
  try {
    const raw = fs.readFileSync(path.join(root, "data", file), "utf8");
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data.length : Array.isArray(data.places) ? data.places.length : 0;
  } catch {
    return 0;
  }
}

const nagoya = countPlaces("seed-places-nagoya.json");
const kansaiTokai = countPlaces("seed-places-kansai-tokai.json");
const osm = countPlaces("seed-places-osm.json");

const stats = {
  curated: nagoya + kansaiTokai,
  osm,
  total: nagoya + kansaiTokai + osm,
  generatedAt: new Date().toISOString(),
};

fs.writeFileSync(
  path.join(root, "data", "catalog-stats.json"),
  JSON.stringify(stats, null, 2) + "\n",
  "utf8",
);
console.log("catalog-stats.json:", stats);
