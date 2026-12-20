import { mkdirSync, copyFileSync } from "node:fs";
mkdirSync("dist/public/assets", { recursive: true });
copyFileSync("ui/src/1017k-ui.js", "dist/public/assets/1017k-ui.js");
copyFileSync("examples/site.css", "dist/public/assets/site.css");
