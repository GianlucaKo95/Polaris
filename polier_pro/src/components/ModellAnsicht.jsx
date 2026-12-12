// 3D-Ansicht eines IFC-Modells (Netze aus lib/ifcModell.js). three.js wird
// erst geladen, wenn die Ansicht erscheint. Gezeichnet wird nur bei Bedarf
// (Drehen, Auswahl), nicht in einer Dauerschleife.
// markiert: Set der Element-IDs, die hervorgehoben werden; onKlick(id) beim Antippen.
import { useEffect, useRef, useState } from "react";

const GRAU = 0xc9ced8, MARKE = 0xf5c400;

function faerben(w, markiert) {
  const aktiv = markiert && markiert.size > 0;
  for (const [id, m] of w.objekte) {
    const an = aktiv && markiert.has(id);
    m.material.color.setHex(an ? MARKE : GRAU);
    if (!aktiv && m.userData.farbe) m.material.color.lerp(m.userData.farbe, 0.25);
    m.material.opacity = an ? 1 : aktiv ? 0.18 : m.userData.glas ? 0.35 : 1;
    m.material.depthWrite = an || !aktiv;
    m.renderOrder = an ? 1 : 0;
  }
  w.zeichne();
}

export function ModellAnsicht({ netze, markiert, onKlick, hoehe = 340 }) {
  const box = useRef(null);
  const welt = useRef(null);
  const [fehler, setFehler] = useState(null);
  const zuletzt = useRef({});
  zuletzt.current = { markiert, onKlick };

  useEffect(() => {
    let aus = false, aufraeumen = () => {};
    (async () => {
      try {
        const THREE = await import("three");
        const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
        if (aus || !box.current) return;
        const el = box.current;
        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        el.appendChild(renderer.domElement);
        const szene = new THREE.Scene();
        szene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 2.2));
        const sonne = new THREE.DirectionalLight(0xffffff, 1.4);
        sonne.position.set(1, 2, 1.5);
        szene.add(sonne);
        const kamera = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);
        const objekte = new Map();
        const huelle = new THREE.Box3();
        for (const [id, n] of netze) {
          const g = new THREE.BufferGeometry();
          g.setAttribute("position", new THREE.BufferAttribute(n.pos, 3));
          g.setIndex(new THREE.BufferAttribute(n.idx, 1));
          g.computeVertexNormals();
          const glas = n.farbe && n.farbe[3] < 0.9;
          const mat = new THREE.MeshLambertMaterial({ color: GRAU, transparent: true, opacity: glas ? 0.35 : 1, side: THREE.DoubleSide });
          const mesh = new THREE.Mesh(g, mat);
          mesh.userData = { id, glas, farbe: n.farbe ? new THREE.Color(n.farbe[0], n.farbe[1], n.farbe[2]) : null };
          szene.add(mesh);
          objekte.set(id, mesh);
          g.computeBoundingBox();
          huelle.union(g.boundingBox);
        }
        const mitte = huelle.getCenter(new THREE.Vector3()), groesse = huelle.getSize(new THREE.Vector3()).length() || 10;
        kamera.position.copy(mitte).add(new THREE.Vector3(0.9, 0.7, 1.1).multiplyScalar(groesse * 0.85));
        const steuer = new OrbitControls(kamera, renderer.domElement);
        steuer.target.copy(mitte);
        const zeichne = () => renderer.render(szene, kamera);
        steuer.addEventListener("change", zeichne);
        steuer.update();
        const groesseSetzen = () => {
          const b = el.clientWidth || 600, h = el.clientHeight || hoehe;
          renderer.setSize(b, h); kamera.aspect = b / h; kamera.updateProjectionMatrix(); zeichne();
        };
        const ro = new ResizeObserver(groesseSetzen); ro.observe(el); groesseSetzen();

        // Antippen ohne Ziehen wählt ein Bauteil
        const strahl = new THREE.Raycaster(), maus = new THREE.Vector2();
        let start = null;
        const runter = e => { start = [e.clientX, e.clientY]; };
        const hoch = e => {
          if (!start || Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 5) return;
          const r = renderer.domElement.getBoundingClientRect();
          maus.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
          strahl.setFromCamera(maus, kamera);
          const treffer = strahl.intersectObjects([...objekte.values()].filter(m => m.visible), false)[0];
          welt.current?.onKlick?.(treffer?.object.userData.id ?? null);
        };
        renderer.domElement.addEventListener("pointerdown", runter);
        renderer.domElement.addEventListener("pointerup", hoch);

        welt.current = { objekte, zeichne, onKlick: zuletzt.current.onKlick };
        faerben(welt.current, zuletzt.current.markiert);
        aufraeumen = () => {
          ro.disconnect(); steuer.dispose();
          for (const m of objekte.values()) { m.geometry.dispose(); m.material.dispose(); }
          renderer.dispose(); renderer.domElement.remove();
        };
      } catch (e) { if (!aus) setFehler(e.message); }
    })();
    return () => { aus = true; aufraeumen(); welt.current = null; };
  }, [netze, hoehe]);

  useEffect(() => {
    if (!welt.current) return;
    welt.current.onKlick = onKlick;
    faerben(welt.current, markiert);
  }, [markiert, onKlick]);

  if (fehler) return <div style={{ fontSize: 13, color: "var(--muted)" }}>3D-Ansicht nicht verfügbar: {fehler}</div>;
  return <div ref={box} aria-label="3D-Ansicht des Modells" style={{ height: hoehe, border: "1px solid var(--border)", background: "var(--surface2)", touchAction: "none", cursor: "grab" }} />;
}
