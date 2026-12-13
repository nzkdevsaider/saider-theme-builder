import * as esbuild from "esbuild";
import { mkdirSync, readFileSync, watch as fsWatch, writeFileSync } from "node:fs";

const watch = process.argv.includes("--watch");
mkdirSync("dist", { recursive: true });

const common = { bundle: true, target: "es2019", logLevel: "warning", legalComments: "none" };

const uiOpts = {
  ...common,
  entryPoints: ["src/ui/main.tsx"],
  write: false,
  format: "iife",
  minify: !watch,
  jsx: "automatic",
  jsxImportSource: "preact",
};

function writeUiHtml(jsText) {
  const js = jsText.replace(/<\/script/gi, "<\\/script");
  const css = readFileSync("src/ui/styles.css", "utf8");
  writeFileSync(
    "dist/ui.html",
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${css}</style></head><body><div id="app"></div><script>${js}</script></body></html>`,
  );
}

async function buildUi() {
  const res = await esbuild.build(uiOpts);
  writeUiHtml(res.outputFiles[0].text);
}

const mainOpts = { ...common, entryPoints: ["src/plugin/main.ts"], outfile: "dist/code.js", format: "iife", minify: !watch };

if (watch) {
  let latestUiJs = "";
  const log = (label) => console.log(`rebuilt ${label}`, new Date().toLocaleTimeString());

  const mainCtx = await esbuild.context({
    ...mainOpts,
    plugins: [{ name: "main-log", setup(b) { b.onEnd((r) => { if (!r.errors.length) log("code.js"); }); } }],
  });
  const uiCtx = await esbuild.context({
    ...uiOpts,
    plugins: [{
      name: "ui-html",
      setup(b) {
        b.onEnd((r) => {
          if (r.errors.length || !r.outputFiles?.[0]) return;
          latestUiJs = r.outputFiles[0].text;
          writeUiHtml(latestUiJs);
          log("ui.html");
        });
      },
    }],
  });

  await Promise.all([mainCtx.watch(), uiCtx.watch()]);
  fsWatch("src/ui/styles.css", () => {
    if (!latestUiJs) return;
    writeUiHtml(latestUiJs);
    log("ui.html (css)");
  });
  console.log("Watching for changes… (Ctrl+C to quit)");
} else if (process.argv.includes("--harness")) {
  await buildUi();
  const sim = await esbuild.build({ ...common, entryPoints: ["tests/harness/sim.ts"], write: false, format: "iife" });
  const html = readFileSync("dist/ui.html", "utf8").replace("<body>", `<body><script>${sim.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script>`);
  writeFileSync("dist/harness.html", html);
  console.log("Open dist/harness.html in a browser");
} else {
  await esbuild.build(mainOpts);
  await buildUi();
  console.log("dist/code.js and dist/ui.html ready");
}
