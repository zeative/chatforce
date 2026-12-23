// The start page uses the web app's font. Copied when the app is built, so the file is in the repository once.
import { copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
copyFileSync(at("../../public/fonts/dm-sans-latin.woff2"), at("../ui/dm-sans-latin.woff2"));
