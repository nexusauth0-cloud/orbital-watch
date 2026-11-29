"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, Suspense } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, useTexture } from "@react-three/drei";
import * as THREE from "three";
import type { GlobeMarker } from "@/components/globe/types";

function makeStars(count: number): Float32Array {
  // Deterministic pseudo-random field; no hydration-dependent values.
  let seed = 20261129;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = next() * 2 - 1;
    const theta = next() * Math.PI * 2;
    const r = 18 + next() * 12;
    const s = Math.sqrt(1 - u * u);
    positions[i * 3] = r * s * Math.cos(theta);
    positions[i * 3 + 1] = r * u;
    positions[i * 3 + 2] = r * s * Math.sin(theta);
  }
  return positions;
}

function Starfield() {
  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(makeStars(900), 3));
    return geo;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <points geometry={geometry}>
      <pointsMaterial color="#8fb3c2" size={0.055} sizeAttenuation transparent opacity={0.65} depthWrite={false} />
    </points>
  );
}

function makeGrid(): Float32Array {
  const positions: number[] = [];
  const radius = 1.004;
  for (let lat = -60; lat <= 60; lat += 30) {
    const phi = (lat * Math.PI) / 180;
    for (let lon = -180; lon < 180; lon += 4) {
      const a = (lon * Math.PI) / 180;
      const b = ((lon + 4) * Math.PI) / 180;
      const point = (angle: number): [number, number, number] => [
        radius * Math.cos(phi) * Math.cos(angle),
        radius * Math.sin(phi),
        -radius * Math.cos(phi) * Math.sin(angle),
      ];
      positions.push(...point(a), ...point(b));
    }
  }
  for (let lon = -180; lon < 180; lon += 30) {
    const angle = (lon * Math.PI) / 180;
    for (let lat = -88; lat < 88; lat += 4) {
      const a = (lat * Math.PI) / 180;
      const b = ((lat + 4) * Math.PI) / 180;
      const point = (phi: number): [number, number, number] => [
        radius * Math.cos(phi) * Math.cos(angle),
        radius * Math.sin(phi),
        -radius * Math.cos(phi) * Math.sin(angle),
      ];
      positions.push(...point(a), ...point(b));
    }
  }
  return new Float32Array(positions);
}

function Earth({ showGrid }: { showGrid: boolean }) {
  const loadedTexture = useTexture("/textures/earth-blue-marble.jpg");
  const texture = useMemo(() => {
    // Clone before configuring: values returned by hooks must not be mutated.
    const copy = loadedTexture.clone();
    copy.colorSpace = THREE.SRGBColorSpace;
    copy.anisotropy = 4;
    copy.needsUpdate = true;
    return copy;
  }, [loadedTexture]);
  const grid = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(makeGrid(), 3));
    return geo;
  }, []);
  useEffect(
    () => () => {
      grid.dispose();
      texture.dispose();
    },
    [grid, texture],
  );

  return (
    <group>
      <mesh>
        <sphereGeometry args={[1, 96, 64]} />
        <meshStandardMaterial map={texture} roughness={0.95} metalness={0} />
      </mesh>
      {showGrid ? (
        <lineSegments geometry={grid}>
          <lineBasicMaterial color="#55d6e6" transparent opacity={0.12} depthWrite={false} />
        </lineSegments>
      ) : null}
      <mesh scale={1.045}>
        <sphereGeometry args={[1, 64, 48]} />
        <shaderMaterial
          transparent
          side={THREE.BackSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          uniforms={{ glowColor: { value: new THREE.Color("#3aa9c9") } }}
          vertexShader={`varying vec3 vNormal; void main() { vNormal = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`}
          fragmentShader={`uniform vec3 glowColor; varying vec3 vNormal; void main() { float intensity = pow(0.62 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 2.0); gl_FragColor = vec4(glowColor, intensity * 0.8); }`}
        />
      </mesh>
    </group>
  );
}

function Markers({
  markers,
  selectedId,
  onSelect,
}: {
  markers: GlobeMarker[];
  selectedId: number | null;
  onSelect: (noradId: number) => void;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => new THREE.SphereGeometry(0.012, 6, 5), []);
  const material = useMemo(
    () => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    [],
  );
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colors = useMemo(
    () =>
      markers.map((marker) => {
        const color = new THREE.Color(marker.color);
        if (marker.noradId === selectedId) color.lerp(new THREE.Color("#ffffff"), 0.55);
        return color;
      }),
    [markers, selectedId],
  );

  useLayoutEffect(() => {
    if (!mesh.current) return;
    markers.forEach((marker, index) => {
      dummy.position.set(marker.position[0], marker.position[1], marker.position[2]);
      const scale = marker.noradId === selectedId ? 2.4 : 1;
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      mesh.current!.setMatrixAt(index, dummy.matrix);
      mesh.current!.setColorAt(index, colors[index]);
    });
    mesh.current.count = markers.length;
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
  }, [markers, selectedId, colors, dummy]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  if (markers.length === 0) return null;
  return (
    <instancedMesh
      ref={mesh}
      args={[geometry, material, Math.max(1, markers.length)]}
      frustumCulled={false}
      onClick={(event) => {
        if (event.instanceId === undefined) return;
        event.stopPropagation();
        const marker = markers[event.instanceId];
        if (marker) onSelect(marker.noradId);
      }}
    />
  );
}

function OrbitPath({ points, color }: { points: Array<[number, number, number]>; color: string }) {
  const line = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(points.flatMap((point) => point), 3),
    );
    const material = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false });
    return new THREE.Line(geometry, material);
  }, [points, color]);
  useEffect(
    () => () => {
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    },
    [line],
  );
  if (points.length < 2) return null;
  return <primitive object={line} />;
}

function CameraRig({ target }: { target: [number, number, number] | null }) {
  const { camera } = useThree();
  const smooth = useRef(new THREE.Vector3());
  useFrame(() => {
    if (!target) return;
    const desired = new THREE.Vector3(...target);
    smooth.current.lerp(desired, 0.06);
    camera.lookAt(smooth.current);
  });
  return null;
}

function Scene({
  markers,
  selectedId,
  onSelect,
  orbitPath,
  showGrid,
  autoRotate,
  focusTarget,
}: {
  markers: GlobeMarker[];
  selectedId: number | null;
  onSelect: (noradId: number) => void;
  orbitPath: Array<[number, number, number]> | null;
  showGrid: boolean;
  autoRotate: boolean;
  focusTarget: [number, number, number] | null;
}) {
  return (
    <>
      <ambientLight intensity={0.42} />
      <directionalLight position={[4, 2.5, 5]} intensity={1.7} color="#e8f6ff" />
      <directionalLight position={[-4, -1, -3]} intensity={0.25} color="#2c6c88" />
      <Starfield />
      <Suspense fallback={null}>
        <Earth showGrid={showGrid} />
      </Suspense>
      <Markers markers={markers} selectedId={selectedId} onSelect={onSelect} />
      {orbitPath ? <OrbitPath points={orbitPath} color="#74e2a6" /> : null}
      <CameraRig target={focusTarget} />
      <OrbitControls
        makeDefault
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        rotateSpeed={0.45}
        zoomSpeed={0.7}
        minDistance={1.3}
        maxDistance={12}
        autoRotate={autoRotate}
        autoRotateSpeed={0.18}
      />
    </>
  );
}

export default function GlobeCanvas(props: {
  markers: GlobeMarker[];
  selectedId: number | null;
  onSelect: (noradId: number) => void;
  orbitPath?: Array<[number, number, number]> | null;
  showGrid?: boolean;
  autoRotate?: boolean;
  focusTarget?: [number, number, number] | null;
}) {
  return (
    <Canvas
      className="!absolute inset-0"
      camera={{ position: [2.1, 1.15, 2.6], fov: 42, near: 0.05, far: 100 }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      dpr={[1, 1.75]}
    >
      <Scene
        markers={props.markers}
        selectedId={props.selectedId}
        onSelect={props.onSelect}
        orbitPath={props.orbitPath ?? null}
        showGrid={props.showGrid ?? true}
        autoRotate={props.autoRotate ?? false}
        focusTarget={props.focusTarget ?? null}
      />
    </Canvas>
  );
}
