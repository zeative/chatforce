// Entry for public/vendor/dicebear-open-peeps.js: DiceBear's renderer and the Open Peeps style, nothing else.
// All of Chatforce's own avatar logic lives in public/app.js and public/avatar-editor.js.
import { Avatar, Style } from "@dicebear/core/lite";
import openPeeps from "@dicebear/styles/open-peeps.json";

globalThis.DiceBear = { Avatar, Style, openPeeps };
