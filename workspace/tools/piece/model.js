// model.js — the page a 3D model is shown on. Everything it needs to know is in the address: ?src=../model.glb and, from
// piece.json, camera ("35deg 65deg auto"), background, exposure and shadow.
(() => {
  const q = new URLSearchParams(location.search);
  const v = document.createElement("model-viewer");
  const set = (k, x) => x != null && v.setAttribute(k, x);
  if (/^#[0-9a-f]{3,8}$/i.test(q.get("background") ?? "")) document.documentElement.style.setProperty("--bg", q.get("background"));
  set("src", q.get("src"));
  set("camera-orbit", q.get("camera") ?? "35deg 68deg auto");
  set("exposure", q.get("exposure") ?? "1.05");
  set("shadow-intensity", q.get("shadow") ?? "0.9");
  for (const [k, x] of Object.entries({ "shadow-softness": "0.8", "tone-mapping": "neutral", "interaction-prompt": "none", "min-field-of-view": "8deg", "max-camera-orbit": "auto 175deg auto", "interpolation-decay": "90", "camera-controls": "", autoplay: "", "touch-action": "none" })) set(k, x);
  v.addEventListener("error", () => document.body.append(Object.assign(document.createElement("p"), { textContent: "This model can't be shown." })));
  v.append(Object.assign(document.createElement("i"), { slot: "progress-bar" })); // no line across the top while it loads
  document.body.append(v);

  const vec = (p) => ({ x: p.x, y: p.y, z: p.z });
  const spots = new Map(); // pin → where its hotspot is, an empty element that model-viewer keeps in place
  let to = null; // where the camera goes while the app turns it
  window.pieceHooks?.({
    at(x, y) {
      const hit = v.loaded ? v.positionAndNormalFromPoint(x, y) : null;
      if (!hit) return { px: x / innerWidth, py: y / innerHeight };
      return { at3: vec(hit.position), n3: vec(hit.normal), text: v.materialFromPoint(x, y)?.name ?? "", px: x / innerWidth, py: y / innerHeight };
    },
    find(pin) {
      if (!pin.at3) return { x: (pin.px ?? 0.5) * innerWidth, y: (pin.py ?? 0.5) * innerHeight, found: false };
      const s = (p) => `${p.x} ${p.y} ${p.z}`;
      const name = `hotspot-${pin.id}`, position = s(pin.at3), normal = s(pin.n3 ?? { x: 0, y: 1, z: 0 });
      if (!spots.has(pin.id)) {
        const h = document.createElement("i");
        h.slot = name;
        Object.assign(h.dataset, { position, normal });
        v.append(h);
      } else if (spots.get(pin.id) !== position) v.updateHotspot({ name, position, normal });
      spots.set(pin.id, position);
      const now = v.queryHotspot(name);
      if (!now?.canvasPosition) {
        requestAnimationFrame(() => window.pieceMoved?.()); // it is there with the next picture
        return { x: (pin.px ?? 0.5) * innerWidth, y: (pin.py ?? 0.5) * innerHeight, found: true };
      }
      return { x: now.canvasPosition.x, y: now.canvasPosition.y, found: true, hidden: !now.facingCamera };
    },
    where() {
      const o = v.loaded ? v.getCameraOrbit() : null;
      return o ? { orbit: `${o.theta.toFixed(3)}rad ${o.phi.toFixed(3)}rad ${o.radius.toFixed(4)}m` } : {};
    },
    move(x, y, dx, dy, wheel) {
      const o = to ?? v.getCameraOrbit();
      if (wheel) v.zoom(-dy / 60);
      else {
        to = { theta: o.theta - dx * 0.008, phi: Math.min(3.05, Math.max(0.05, o.phi - dy * 0.008)) };
        v.cameraOrbit = `${to.theta}rad ${to.phi}rad auto`;
      }
    },
  });
  v.addEventListener("camera-change", (e) => {
    if (e.detail.source === "user-interaction") to = null;
    window.pieceMoved?.();
  });
  addEventListener("resize", () => setTimeout(() => window.pieceMoved?.(), 250)); // the picture follows a moment later
  v.addEventListener("load", () => {
    document.documentElement.dataset.loaded = "1";
    window.pieceMoved?.();
  });
  v.addEventListener("error", () => (document.documentElement.dataset.loaded = "error"));
})();
