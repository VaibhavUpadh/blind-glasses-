"use client";

import { Camera, Cpu, Radio, RotateCcw, RotateCw, Volume2, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type PartId = "camera" | "ultrasonic" | "frame" | "electronics" | "voice";
type Target = [number, number, number];
type ViewMode = "front" | "three-quarter" | "side" | "top" | "rear";

interface ProductPart {
  id: PartId;
  title: string;
  status: string;
  description: string;
  target: Target;
  icon: typeof Camera;
}

interface ViewerActions {
  reset: () => void;
  zoom: (factor: number) => void;
  focus: (target: Target) => void;
  view: (mode: ViewMode) => void;
  setAutoRotate: (enabled: boolean) => void;
}

const parts: ProductPart[] = [
  {
    id: "camera",
    title: "Front camera",
    status: "Concept placement",
    description: "The supplied design shows a forward-facing camera. In the current prototype, vision runs from the laptop camera; an integrated glasses camera is not verified.",
    target: [-0.1, 0.3, 0.08],
    icon: Camera,
  },
  {
    id: "ultrasonic",
    title: "Ultrasonic sensor",
    status: "Prototype component",
    description: "The ESP32 prototype reports one forward range reading. It is not matched to an individual camera-detected object.",
    target: [0.17, -0.08, 0.12],
    icon: Radio,
  },
  {
    id: "electronics",
    title: "Frame electronics",
    status: "Placement unverified",
    description: "The concept image suggests electronics in the temple. Exact board, wiring, size, and internal layout need a real hardware or CAD model.",
    target: [0.85, 0.02, -0.72],
    icon: Cpu,
  },
  {
    id: "voice",
    title: "Voice input and output",
    status: "Laptop in current prototype",
    description: "Voice interaction currently uses the laptop or browser microphone and speakers. Dedicated glasses microphone and audio hardware are future work.",
    target: [0.83, -0.02, -0.42],
    icon: Volume2,
  },
  {
    id: "frame",
    title: "Frame and temples",
    status: "Illustrative geometry",
    description: "This shape is a rough visual concept based on the supplied poster. Frame dimensions, material, weight, fit, and finish have not been specified.",
    target: [0, 0, 0],
    icon: Camera,
  },
];

function roundedRectangle(THREE: typeof import("three"), width: number, height: number, radius: number) {
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-halfWidth + radius, -halfHeight);
  shape.lineTo(halfWidth - radius, -halfHeight);
  shape.quadraticCurveTo(halfWidth, -halfHeight, halfWidth, -halfHeight + radius);
  shape.lineTo(halfWidth, halfHeight - radius);
  shape.quadraticCurveTo(halfWidth, halfHeight, halfWidth - radius, halfHeight);
  shape.lineTo(-halfWidth + radius, halfHeight);
  shape.quadraticCurveTo(-halfWidth, halfHeight, -halfWidth, halfHeight - radius);
  shape.lineTo(-halfWidth, -halfHeight + radius);
  shape.quadraticCurveTo(-halfWidth, -halfHeight, -halfWidth + radius, -halfHeight);
  return shape;
}

export default function ProductViewer() {
  const mountRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<ViewerActions | null>(null);
  const [selectedPart, setSelectedPart] = useState(parts[0]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [autoRotate, setAutoRotate] = useState(false);
  const [activeView, setActiveView] = useState<ViewMode>("three-quarter");

  useEffect(() => {
    let cancelled = false;
    let animationFrame = 0;
    let renderer: import("three").WebGLRenderer | null = null;
    let controls: import("three/examples/jsm/controls/OrbitControls.js").OrbitControls | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let cleanupPointerHandlers: (() => void) | null = null;
    const geometries: import("three").BufferGeometry[] = [];
    const materials: import("three").Material[] = [];

    const initialize = async () => {
      try {
        const [THREE, { OrbitControls }] = await Promise.all([
          import("three"),
          import("three/examples/jsm/controls/OrbitControls.js"),
        ]);
        if (cancelled || !mountRef.current) return;

        const mount = mountRef.current;
        const scene = new THREE.Scene();
        scene.background = new THREE.Color("#0b1017");
        scene.fog = new THREE.Fog("#0b1017", 8, 15);

        const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
        camera.position.set(0, 0.28, 3.5);

        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.1;
        mount.replaceChildren(renderer.domElement);

        controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.075;
        controls.enablePan = false;
        controls.autoRotate = false;
        controls.autoRotateSpeed = 0.8;
        controls.minDistance = 1.9;
        controls.maxDistance = 6;
        controls.minPolarAngle = 0.3;
        controls.maxPolarAngle = 2.8;
        controls.target.set(0, -0.02, -0.48);
        controls.update();

        scene.add(new THREE.HemisphereLight(0xbdeeff, 0x18202d, 2.1));
        const keyLight = new THREE.DirectionalLight(0xffffff, 3.2);
        keyLight.position.set(-2.2, 3.3, 4);
        scene.add(keyLight);
        const rimLight = new THREE.PointLight(0x23d8ff, 22, 8);
        rimLight.position.set(2.4, 1.1, -1.8);
        scene.add(rimLight);
        const fillLight = new THREE.PointLight(0x5979ff, 11, 7);
        fillLight.position.set(-2.8, 0.2, -1);
        scene.add(fillLight);

        const frameMaterial = new THREE.MeshStandardMaterial({
          color: 0x10151d,
          metalness: 0.72,
          roughness: 0.24,
        });
        const hingeMaterial = new THREE.MeshStandardMaterial({
          color: 0x758697,
          metalness: 0.82,
          roughness: 0.2,
        });
        const lensMaterial = new THREE.MeshPhysicalMaterial({
          color: 0x9fe5ee,
          metalness: 0.08,
          roughness: 0.14,
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const glassMaterial = new THREE.MeshStandardMaterial({
          color: 0x07121d,
          metalness: 0.35,
          roughness: 0.16,
        });
        const blueMaterial = new THREE.MeshStandardMaterial({
          color: 0x39ccff,
          emissive: 0x138cff,
          emissiveIntensity: 2.4,
          metalness: 0.2,
          roughness: 0.2,
        });
        const materialsToDispose = [frameMaterial, hingeMaterial, lensMaterial, glassMaterial, blueMaterial];
        materials.push(...materialsToDispose);

        const glasses = new THREE.Group();
        scene.add(glasses);

        for (const centerX of [-0.48, 0.48]) {
          const lensShape = roundedRectangle(THREE, 0.72, 0.44, 0.13);
          const lens = new THREE.Mesh(new THREE.ShapeGeometry(lensShape, 12), lensMaterial);
          geometries.push(lens.geometry);
          lens.position.set(centerX, 0, -0.015);
          lens.userData.partId = "frame";
          glasses.add(lens);

          const frameShape = roundedRectangle(THREE, 0.86, 0.56, 0.16);
          const rimPoints = frameShape.getPoints(8).map((point) => new THREE.Vector3(point.x + centerX, point.y, 0.025));
          const rimCurve = new THREE.CatmullRomCurve3(rimPoints, true, "centripetal");
          const rim = new THREE.Mesh(new THREE.TubeGeometry(rimCurve, 96, 0.035, 10, true), frameMaterial);
          geometries.push(rim.geometry);
          rim.userData.partId = "frame";
          glasses.add(rim);

          const innerAccentShape = roundedRectangle(THREE, 0.75, 0.47, 0.135);
          const accentPoints = innerAccentShape.getPoints(8).map((point) => new THREE.Vector3(point.x + centerX, point.y, 0.015));
          const accentCurve = new THREE.CatmullRomCurve3(accentPoints, true, "centripetal");
          const accent = new THREE.Mesh(new THREE.TubeGeometry(accentCurve, 80, 0.012, 6, true), hingeMaterial);
          geometries.push(accent.geometry);
          accent.userData.partId = "frame";
          glasses.add(accent);
        }

        const tube = (
          points: [number, number, number][],
          radius: number,
          material: import("three").Material,
          partId: PartId = "frame",
        ) => {
          const curve = new THREE.CatmullRomCurve3(
            points.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
            false,
            "centripetal",
          );
          const geometry = new THREE.TubeGeometry(curve, Math.max(24, points.length * 12), radius, 10, false);
          geometries.push(geometry);
          const mesh = new THREE.Mesh(geometry, material);
          mesh.userData.partId = partId;
          glasses.add(mesh);
          return mesh;
        };

        tube([[-0.06, 0.08, 0.025], [-0.025, 0.15, 0.035], [0.025, 0.15, 0.035], [0.06, 0.08, 0.025]], 0.035, frameMaterial);
        tube([[-0.12, -0.08, -0.02], [-0.16, -0.18, -0.05], [-0.23, -0.2, -0.08]], 0.018, hingeMaterial);
        tube([[0.12, -0.08, -0.02], [0.16, -0.18, -0.05], [0.23, -0.2, -0.08]], 0.018, hingeMaterial);

        for (const side of [-1, 1]) {
          tube(
            [
              [side * 0.88, 0.01, 0],
              [side * 1.02, 0, -0.24],
              [side * 1.01, -0.015, -0.68],
              [side * 0.94, -0.07, -1.05],
              [side * 0.84, -0.18, -1.31],
            ],
            0.052,
            frameMaterial,
            "frame",
          );

          const hingeGeometry = new THREE.CylinderGeometry(0.065, 0.065, 0.13, 20);
          geometries.push(hingeGeometry);
          const hinge = new THREE.Mesh(hingeGeometry, hingeMaterial);
          hinge.rotation.z = Math.PI / 2;
          hinge.position.set(side * 0.87, 0.01, 0.01);
          hinge.userData.partId = "frame";
          glasses.add(hinge);
        }

        const cameraHousing = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.12, 0.12), frameMaterial);
        geometries.push(cameraHousing.geometry);
        cameraHousing.position.set(-0.1, 0.31, 0.045);
        cameraHousing.userData.partId = "camera";
        glasses.add(cameraHousing);

        const cameraLensGeometry = new THREE.CylinderGeometry(0.048, 0.048, 0.025, 24);
        geometries.push(cameraLensGeometry);
        const cameraLens = new THREE.Mesh(cameraLensGeometry, glassMaterial);
        cameraLens.rotation.x = Math.PI / 2;
        cameraLens.position.set(-0.1, 0.31, 0.115);
        cameraLens.userData.partId = "camera";
        glasses.add(cameraLens);

        const cameraGlintGeometry = new THREE.CircleGeometry(0.018, 20);
        geometries.push(cameraGlintGeometry);
        const cameraGlint = new THREE.Mesh(cameraGlintGeometry, blueMaterial);
        cameraGlint.position.set(-0.1, 0.31, 0.132);
        cameraGlint.userData.partId = "camera";
        glasses.add(cameraGlint);

        const sensorRingGeometry = new THREE.CylinderGeometry(0.09, 0.09, 0.055, 28);
        geometries.push(sensorRingGeometry);
        const sensorRing = new THREE.Mesh(sensorRingGeometry, hingeMaterial);
        sensorRing.rotation.x = Math.PI / 2;
        sensorRing.position.set(0.17, -0.08, 0.055);
        sensorRing.userData.partId = "ultrasonic";
        glasses.add(sensorRing);

        const sensorFaceGeometry = new THREE.CircleGeometry(0.062, 28);
        geometries.push(sensorFaceGeometry);
        const sensorFace = new THREE.Mesh(sensorFaceGeometry, glassMaterial);
        sensorFace.position.set(0.17, -0.08, 0.09);
        sensorFace.userData.partId = "ultrasonic";
        glasses.add(sensorFace);

        const ledGeometry = new THREE.SphereGeometry(0.028, 16, 12);
        geometries.push(ledGeometry);
        const led = new THREE.Mesh(ledGeometry, blueMaterial);
        led.position.set(0.98, 0.075, -0.25);
        led.userData.partId = "frame";
        glasses.add(led);

        const raycaster = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        let pointerStart: { x: number; y: number } | null = null;
        const onPointerDown = (event: PointerEvent) => {
          pointerStart = { x: event.clientX, y: event.clientY };
        };
        const onPointerUp = (event: PointerEvent) => {
          if (!pointerStart || Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 6) {
            pointerStart = null;
            return;
          }
          pointerStart = null;
          const bounds = renderer?.domElement.getBoundingClientRect();
          if (!bounds?.width || !bounds.height) return;
          pointer.set(
            ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
            -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
          );
          raycaster.setFromCamera(pointer, camera);
          const [hit] = raycaster.intersectObject(glasses, true);
          let object: import("three").Object3D | null = hit?.object ?? null;
          while (object && !object.userData.partId) object = object.parent;
          const part = parts.find((item) => item.id === object?.userData.partId);
          if (!part) return;
          setSelectedPart(part);
          actionsRef.current?.focus(part.target);
        };
        renderer.domElement.addEventListener("pointerdown", onPointerDown);
        renderer.domElement.addEventListener("pointerup", onPointerUp);
        renderer.domElement.style.cursor = "grab";
        cleanupPointerHandlers = () => {
          renderer?.domElement.removeEventListener("pointerdown", onPointerDown);
          renderer?.domElement.removeEventListener("pointerup", onPointerUp);
        };

        const pedestalMaterial = new THREE.MeshStandardMaterial({
          color: 0x111c29,
          metalness: 0.6,
          roughness: 0.34,
        });
        const pedestalGeometry = new THREE.CylinderGeometry(1.42, 1.55, 0.1, 64);
        geometries.push(pedestalGeometry);
        materials.push(pedestalMaterial);
        const pedestal = new THREE.Mesh(pedestalGeometry, pedestalMaterial);
        pedestal.position.set(0, -0.46, -0.5);
        scene.add(pedestal);

        const resize = () => {
          if (!renderer || !mount.clientWidth || !mount.clientHeight) return;
          camera.aspect = mount.clientWidth / mount.clientHeight;
          camera.updateProjectionMatrix();
          renderer.setSize(mount.clientWidth, mount.clientHeight, false);
        };
        resize();
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(mount);

        actionsRef.current = {
          reset: () => {
            camera.position.set(0, 0.28, 3.5);
            controls?.target.set(0, -0.02, -0.48);
            controls?.update();
          },
          zoom: (factor) => {
            if (!controls) return;
            const offset = camera.position.clone().sub(controls.target);
            const nextDistance = THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance);
            camera.position.copy(controls.target).add(offset.setLength(nextDistance));
            controls.update();
          },
          focus: (target) => {
            if (!controls) return;
            const nextTarget = new THREE.Vector3(...target);
            const offset = camera.position.clone().sub(controls.target);
            controls.target.copy(nextTarget);
            camera.position.copy(nextTarget).add(offset);
            controls.update();
          },
          view: (mode) => {
            if (!controls) return;
            const positions: Record<ViewMode, [number, number, number]> = {
              front: [0, 0.18, 3.7],
              "three-quarter": [2.15, 1.15, 3.55],
              side: [3.7, 0.18, 0],
              top: [0, 3.7, 0.12],
              rear: [0, 0.18, -3.7],
            };
            const target = new THREE.Vector3(0, -0.02, -0.48);
            camera.position.copy(target).add(new THREE.Vector3(...positions[mode]));
            controls.target.copy(target);
            controls.update();
          },
          setAutoRotate: (enabled) => {
            if (controls) controls.autoRotate = enabled;
          },
        };

        const render = () => {
          if (!renderer || !controls) return;
          controls.update();
          renderer.render(scene, camera);
          animationFrame = window.requestAnimationFrame(render);
        };
        render();
        setLoading(false);
      } catch (viewerError) {
        if (!cancelled) {
          setError(viewerError instanceof Error ? viewerError.message : "The 3D viewer could not start.");
          setLoading(false);
        }
      }
    };

    void initialize();

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(animationFrame);
      resizeObserver?.disconnect();
      controls?.dispose();
      cleanupPointerHandlers?.();
      actionsRef.current = null;
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      renderer?.dispose();
      renderer?.domElement.remove();
    };
  }, []);

  const selectPart = (part: ProductPart) => {
    setSelectedPart(part);
    actionsRef.current?.focus(part.target);
  };

  return (
    <div className="product-viewer-card">
      <div className="product-stage">
        <div ref={mountRef} className="product-canvas" aria-label="Rotatable illustrative 3D model of SAFETRIX glasses" />
        <div className="product-stage-badge">ILLUSTRATIVE CONCEPT · NOT CAD</div>
        <div className="product-view-presets" aria-label="Choose model view">
          {([
            ["front", "Front"],
            ["three-quarter", "3/4"],
            ["side", "Side"],
            ["top", "Top"],
            ["rear", "Rear"],
          ] as const).map(([view, label]) => (
            <button
              type="button"
              className={activeView === view ? "active" : ""}
              key={view}
              onClick={() => {
                setActiveView(view);
                actionsRef.current?.view(view);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="product-stage-controls" aria-label="3D model controls">
          <button type="button" onClick={() => actionsRef.current?.zoom(0.82)} aria-label="Zoom in"><ZoomIn size={17} /></button>
          <button type="button" onClick={() => actionsRef.current?.zoom(1.22)} aria-label="Zoom out"><ZoomOut size={17} /></button>
          <button
            type="button"
            onClick={() => {
              setActiveView("three-quarter");
              actionsRef.current?.reset();
            }}
            aria-label="Reset model view"
          >
            <RotateCcw size={17} />
          </button>
          <button
            type="button"
            className={autoRotate ? "active" : ""}
            onClick={() => {
              const next = !autoRotate;
              setAutoRotate(next);
              actionsRef.current?.setAutoRotate(next);
            }}
            aria-label={autoRotate ? "Stop auto-rotate" : "Start auto-rotate"}
            aria-pressed={autoRotate}
          >
            <RotateCw size={17} />
          </button>
        </div>
        {loading && <div className="product-stage-message">Loading interactive model…</div>}
        {error && <div className="product-stage-message error" role="alert">{error}</div>}
        <div className="product-stage-hint">Drag to rotate · pinch or scroll to zoom · select a view above</div>
      </div>
      <p className="product-model-disclaimer">Illustrative external shape reconstructed from the supplied poster; it does not represent confirmed dimensions or internal hardware.</p>
      <div className="product-part-list" aria-label="Explore product components">
        {parts.map((part) => {
          const Icon = part.icon;
          return (
            <button
              className={selectedPart.id === part.id ? "product-part-button active" : "product-part-button"}
              type="button"
              key={part.id}
              onClick={() => selectPart(part)}
              aria-pressed={selectedPart.id === part.id}
            >
              <Icon size={16} />
              <span>{part.title}</span>
            </button>
          );
        })}
      </div>
      <div className="product-part-detail" aria-live="polite">
        <div><strong>{selectedPart.title}</strong><span>{selectedPart.status}</span></div>
        <p>{selectedPart.description}</p>
      </div>
    </div>
  );
}
