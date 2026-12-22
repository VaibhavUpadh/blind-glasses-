"use client";

import { Camera, Cpu, Radio, RotateCcw, RotateCw, Volume2, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type PartId = "camera" | "ultrasonic" | "frame" | "electronics" | "voice";
type FutureModuleId = "display" | "processor" | "audio" | "battery";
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
  setExplode: (amount: number) => void;
  setFold: (amount: number) => void;
  setLabelsVisible: (enabled: boolean) => void;
  setFutureModule: (id: FutureModuleId, enabled: boolean) => void;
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

const futureModules: Array<{ id: FutureModuleId; title: string; detail: string }> = [
  { id: "display", title: "Lens display", detail: "Illustrative HUD only" },
  { id: "processor", title: "AI processor", detail: "Illustrative module only" },
  { id: "audio", title: "Open-ear audio", detail: "Illustrative modules only" },
  { id: "battery", title: "Battery pack", detail: "Illustrative module only" },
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
  const calloutRefs = useRef(new Map<PartId, HTMLButtonElement>());
  const [selectedPart, setSelectedPart] = useState(parts[0]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [autoRotate, setAutoRotate] = useState(false);
  const [activeView, setActiveView] = useState<ViewMode | "custom">("three-quarter");
  const [explodeAmount, setExplodeAmount] = useState(0);
  const [foldAmount, setFoldAmount] = useState(0);
  const [labelsVisible, setLabelsVisible] = useState(true);
  const [enabledModules, setEnabledModules] = useState<Record<FutureModuleId, boolean>>({
    display: false,
    processor: false,
    audio: false,
    battery: false,
  });

  useEffect(() => {
    let cancelled = false;
    let animationFrame = 0;
    let renderer: import("three").WebGLRenderer | null = null;
    let controls: import("three/examples/jsm/controls/OrbitControls.js").OrbitControls | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let cleanupPointerHandlers: (() => void) | null = null;
    let cleanupControlStart: (() => void) | null = null;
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
        const onControlStart = () => {
          setActiveView("custom");
          if (controls?.autoRotate) {
            controls.autoRotate = false;
            setAutoRotate(false);
          }
        };
        controls.addEventListener("start", onControlStart);
        cleanupControlStart = () => controls?.removeEventListener("start", onControlStart);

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
        const frontGroup = new THREE.Group();
        const lensGroup = new THREE.Group();
        const cameraGroup = new THREE.Group();
        const sensorGroup = new THREE.Group();
        const nosePadGroup = new THREE.Group();
        const leftTemple = new THREE.Group();
        const rightTemple = new THREE.Group();
        glasses.add(frontGroup, lensGroup, cameraGroup, sensorGroup, nosePadGroup, leftTemple, rightTemple);
        cameraGroup.position.set(-0.1, 0.34, 0.12);
        sensorGroup.position.set(0.17, -0.08, 0.12);

        const makeMesh = (
          geometry: import("three").BufferGeometry,
          material: import("three").Material,
          parent: import("three").Group,
          position: Target = [0, 0, 0],
          partId?: PartId,
        ) => {
          geometries.push(geometry);
          const mesh = new THREE.Mesh(geometry, material);
          mesh.position.set(...position);
          if (partId) mesh.userData.partId = partId;
          parent.add(mesh);
          return mesh;
        };

        for (const centerX of [-0.48, 0.48]) {
          const frameShape = roundedRectangle(THREE, 0.92, 0.58, 0.17);
          frameShape.holes.push(roundedRectangle(THREE, 0.76, 0.42, 0.12));
          const frameGeometry = new THREE.ExtrudeGeometry(frameShape, {
            depth: 0.075,
            bevelEnabled: true,
            bevelThickness: 0.018,
            bevelSize: 0.012,
            bevelSegments: 3,
            curveSegments: 12,
          });
          makeMesh(frameGeometry, frameMaterial, frontGroup, [centerX, 0, 0], "frame");

          const lensShape = roundedRectangle(THREE, 0.73, 0.39, 0.11);
          makeMesh(new THREE.ShapeGeometry(lensShape, 12), lensMaterial, lensGroup, [centerX, 0, -0.015], "frame");

          const hinge = makeMesh(
            new THREE.CylinderGeometry(0.055, 0.055, 0.13, 20),
            hingeMaterial,
            frontGroup,
            [centerX * 1.82, 0.02, -0.015],
            "frame",
          );
          hinge.rotation.z = Math.PI / 2;
        }

        makeMesh(
          new THREE.ExtrudeGeometry(roundedRectangle(THREE, 0.24, 0.16, 0.07), { depth: 0.09, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 2 }),
          frameMaterial,
          frontGroup,
          [0, 0.015, 0],
          "frame",
        );
        makeMesh(new THREE.BoxGeometry(1.72, 0.1, 0.105), frameMaterial, frontGroup, [0, 0.315, -0.01], "frame");

        const tube = (
          points: [number, number, number][],
          radius: number,
          material: import("three").Material,
          partId: PartId = "frame",
          parent: import("three").Group = glasses,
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
          parent.add(mesh);
          return mesh;
        };

        tube([[-0.06, 0.06, 0.025], [-0.025, 0.14, 0.035], [0.025, 0.14, 0.035], [0.06, 0.06, 0.025]], 0.026, frameMaterial, "frame", frontGroup);
        tube([[-0.12, -0.08, -0.06], [-0.16, -0.18, -0.12], [-0.23, -0.2, -0.14]], 0.012, hingeMaterial, "frame", nosePadGroup);
        tube([[0.12, -0.08, -0.06], [0.16, -0.18, -0.12], [0.23, -0.2, -0.14]], 0.012, hingeMaterial, "frame", nosePadGroup);
        for (const side of [-1, 1]) {
          const nosePad = makeMesh(
            new THREE.SphereGeometry(0.07, 18, 12),
            lensMaterial,
            nosePadGroup,
            [side * 0.18, -0.2, -0.15],
            "frame",
          );
          nosePad.scale.set(0.66, 1.35, 0.42);
        }

        for (const [side, temple] of [[-1, leftTemple], [1, rightTemple]] as const) {
          temple.position.set(side * 0.88, 0.02, -0.02);
          tube(
            [
              [0, 0, 0],
              [side * 0.12, -0.005, -0.24],
              [side * 0.12, -0.018, -0.63],
              [side * 0.08, -0.065, -1.02],
              [side * 0.01, -0.17, -1.26],
            ],
            0.046,
            frameMaterial,
            "frame",
            temple,
          );
          if (side > 0) {
            makeMesh(new THREE.BoxGeometry(0.13, 0.09, 0.43), hingeMaterial, temple, [0.02, 0.015, -0.52], "electronics");
            makeMesh(new THREE.BoxGeometry(0.018, 0.045, 0.16), blueMaterial, temple, [0.09, 0.045, -0.5], "electronics");
          }
        }

        makeMesh(new THREE.BoxGeometry(0.25, 0.105, 0.15), frameMaterial, cameraGroup, [0, 0, 0], "camera");
        const cameraLens = makeMesh(new THREE.CylinderGeometry(0.055, 0.055, 0.035, 28), glassMaterial, cameraGroup, [0, 0, 0.09], "camera");
        cameraLens.rotation.x = Math.PI / 2;
        makeMesh(new THREE.CircleGeometry(0.02, 18), blueMaterial, cameraGroup, [0, 0.012, 0.112], "camera");

        makeMesh(new THREE.CylinderGeometry(0.105, 0.105, 0.055, 28), hingeMaterial, sensorGroup, [0, 0, 0], "ultrasonic").rotation.x = Math.PI / 2;
        makeMesh(new THREE.CircleGeometry(0.074, 28), glassMaterial, sensorGroup, [0, 0, 0.033], "ultrasonic");
        for (const radius of [0.052, 0.03]) {
          makeMesh(new THREE.TorusGeometry(radius, 0.006, 7, 28), blueMaterial, sensorGroup, [0, 0, 0.04], "ultrasonic");
        }

        const futureMaterial = new THREE.MeshStandardMaterial({
          color: 0xf0b44d,
          emissive: 0x9b580c,
          emissiveIntensity: 0.35,
          metalness: 0.45,
          roughness: 0.32,
          transparent: true,
          opacity: 0.86,
        });
        materials.push(futureMaterial);
        const moduleGroups: Record<FutureModuleId, import("three").Group[]> = {
          display: [new THREE.Group()],
          processor: [new THREE.Group()],
          audio: [new THREE.Group(), new THREE.Group()],
          battery: [new THREE.Group()],
        };
        lensGroup.add(moduleGroups.display[0]);
        frontGroup.add(moduleGroups.processor[0]);
        leftTemple.add(moduleGroups.battery[0], moduleGroups.audio[0]);
        rightTemple.add(moduleGroups.audio[1]);
        makeMesh(new THREE.BoxGeometry(0.29, 0.18, 0.012), futureMaterial, moduleGroups.display[0], [0.22, 0.02, 0.045]);
        makeMesh(new THREE.BoxGeometry(0.3, 0.11, 0.18), futureMaterial, moduleGroups.processor[0], [-0.08, 0.42, 0]);
        for (const audioGroup of moduleGroups.audio) {
          makeMesh(new THREE.CylinderGeometry(0.07, 0.07, 0.045, 20), futureMaterial, audioGroup, [0, -0.03, -0.68]);
        }
        makeMesh(new THREE.BoxGeometry(0.1, 0.11, 0.3), futureMaterial, moduleGroups.battery[0], [-0.03, -0.01, -0.7]);
        for (const groups of Object.values(moduleGroups)) {
          for (const group of groups) group.visible = false;
        }

        const explodeParts = [
          { group: lensGroup, offset: new THREE.Vector3(0, 0, 0.34) },
          { group: cameraGroup, offset: new THREE.Vector3(0, 0.26, 0.26) },
          { group: sensorGroup, offset: new THREE.Vector3(0, -0.22, 0.32) },
          { group: nosePadGroup, offset: new THREE.Vector3(0, -0.3, -0.12) },
          { group: leftTemple, offset: new THREE.Vector3(-0.18, 0.04, -0.13) },
          { group: rightTemple, offset: new THREE.Vector3(0.18, 0.04, -0.13) },
        ].map((part) => ({ ...part, base: part.group.position.clone() }));
        let explodeAmount = 0;
        let foldAmount = 0;
        let labelsOn = true;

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
          setExplode: (amount) => {
            explodeAmount = amount;
          },
          setFold: (amount) => {
            foldAmount = amount;
          },
          setLabelsVisible: (enabled) => {
            labelsOn = enabled;
          },
          setFutureModule: (id, enabled) => {
            for (const group of moduleGroups[id]) group.visible = enabled;
          },
        };

        const render = () => {
          if (!renderer || !controls) return;
          for (const part of explodeParts) {
            part.group.position.copy(part.base).addScaledVector(part.offset, explodeAmount);
          }
          leftTemple.rotation.y = -foldAmount * 1.25;
          rightTemple.rotation.y = foldAmount * 1.25;
          controls.update();
          scene.updateMatrixWorld(true);
          for (const part of parts) {
            const label = calloutRefs.current.get(part.id);
            if (!label) continue;
            const point = new THREE.Vector3(...part.target);
            glasses.localToWorld(point);
            point.project(camera);
            const isVisible = labelsOn && point.z >= -1 && point.z <= 1
              && point.x >= -1.05 && point.x <= 1.05
              && point.y >= -1.05 && point.y <= 1.05;
            label.style.display = isVisible ? "block" : "none";
            if (isVisible) {
              const x = (point.x * 0.5 + 0.5) * mount.clientWidth;
              const y = (-point.y * 0.5 + 0.5) * mount.clientHeight;
              label.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
            }
          }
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
      cleanupControlStart?.();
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
        <div className="product-callout-layer" aria-label="Interactive component callouts">
          {parts.map((part) => (
            <button
              key={part.id}
              type="button"
              ref={(element) => {
                if (element) calloutRefs.current.set(part.id, element);
                else calloutRefs.current.delete(part.id);
              }}
              className={selectedPart.id === part.id ? "product-callout active" : "product-callout"}
              style={{ display: "none" }}
              onClick={() => selectPart(part)}
              aria-label={`Inspect ${part.title}`}
            >
              {part.title}
            </button>
          ))}
        </div>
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
      <div className="product-model-adjustments">
        <label className="product-range-control">
          <span><strong>Exploded parts</strong><output>{Math.round(explodeAmount * 100)}%</output></span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={explodeAmount}
            disabled={loading}
            onChange={(event) => {
              const amount = Number(event.target.value);
              setExplodeAmount(amount);
              actionsRef.current?.setExplode(amount);
            }}
          />
        </label>
        <label className="product-range-control">
          <span><strong>Fold temples</strong><output>{Math.round(foldAmount * 100)}%</output></span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={foldAmount}
            disabled={loading}
            onChange={(event) => {
              const amount = Number(event.target.value);
              setFoldAmount(amount);
              actionsRef.current?.setFold(amount);
            }}
          />
        </label>
        <label className="product-label-toggle">
          <input
            type="checkbox"
            checked={labelsVisible}
            disabled={loading}
            onChange={(event) => {
              setLabelsVisible(event.target.checked);
              actionsRef.current?.setLabelsVisible(event.target.checked);
            }}
          />
          <span>Show model callouts</span>
        </label>
      </div>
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
      <div className="product-future-modules">
        <div className="product-future-heading">
          <strong>Future module previews</strong>
          <span>Visual concepts only · not installed hardware</span>
        </div>
        <div className="product-future-toggles">
          {futureModules.map((module) => (
            <label key={module.id} className={enabledModules[module.id] ? "product-future-toggle active" : "product-future-toggle"}>
              <input
                type="checkbox"
                checked={enabledModules[module.id]}
                disabled={loading}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  setEnabledModules((current) => ({ ...current, [module.id]: enabled }));
                  actionsRef.current?.setFutureModule(module.id, enabled);
                }}
              />
              <span><strong>{module.title}</strong><small>{module.detail}</small></span>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
