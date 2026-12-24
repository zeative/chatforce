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
  document.body.append(v);

  const vec = (p) => ({ x: p.x, y: p.y, z: p.z });
  const spots = new Map(); // pin → its hotspot, an empty element model-viewer keeps in place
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
      if (!spots.has(pin.id)) {
        const h = document.createElement("i");
        h.slot = `hotspot-${pin.id}`;
        h.dataset.position = s(pin.at3);
        h.dataset.normal = s(pin.n3 ?? { x: 0, y: 1, z: 0 });
        v.append(h);
        spots.set(pin.id, h);
      }
      const now = v.queryHotspot(`hotspot-${pin.id}`);
      if (!now?.canvasPosition) return { x: -99, y: -99, found: true, hidden: true };
      return { x: now.canvasPosition.x, y: now.canvasPosition.y, found: true, hidden: !now.facingCamera };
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
  v.addEventListener("load", () => {
    document.documentElement.dataset.loaded = "1";
    window.pieceMoved?.();
  });
  v.addEventListener("error", () => (document.documentElement.dataset.loaded = "error"));
})();
