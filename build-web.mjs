import * as esbuild from "esbuild";
import fs from "fs";
import path from "path";
import { webConfig } from "./esbuild.web.mjs";

const outdir = "dist/web";

export function copyWebStaticAssets() {
  fs.mkdirSync(outdir, { recursive: true });
  fs.copyFileSync("src/web/index.html", path.join(outdir, "index.html"));
  fs.copyFileSync(
    "src/static/locales.json",
    path.join(outdir, "static", "locales.json")
  );
  fs.cpSync("src/static/images", path.join(outdir, "static", "images"), {
    recursive: true,
  });
  fs.cpSync("src/static/locales", path.join(outdir, "static", "locales"), {
    recursive: true,
  });
}

async function build() {
  fs.rmSync(outdir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outdir, "static"), { recursive: true });

  console.log(
    `Building standalone web renderer (${process.env.NODE_ENV || "development"})...`
  );
  const result = await esbuild.build(webConfig);
  if (result.metafile) {
    fs.writeFileSync(
      path.join(outdir, "metafile.json"),
      JSON.stringify(result.metafile)
    );
  }
  copyWebStaticAssets();
  console.log("Standalone web renderer built in dist/web!");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  build().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
