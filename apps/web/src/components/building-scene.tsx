import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, type Ref, useImperativeHandle, useRef } from 'react';
import { CanvasTexture, SRGBColorSpace, Vector3 } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Unit } from '../api/types';
import { FLOOR_HEIGHT, layOut, type Box } from '../lib/building';
import { unitStatus } from '../lib/units';

/** Doors and windows are many small shapes; very large buildings are drawn without them. */
const MOST_WITH_DETAILS = 200;
const VIEW_ANGLE = 40;
const UP = new Vector3(0, 1, 0);

/** What the buttons below the building can do. */
export interface SceneHandle {
  turn: (degrees: number) => void;
  /** Below 1 is closer, above 1 further away. */
  zoom: (factor: number) => void;
}

interface SceneProps {
  units: Unit[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  ref: Ref<SceneHandle>;
}

/** Its own file, loaded only when a building is opened: Three.js is larger than the rest of the app. */
export default function BuildingScene({ units, selectedId, onSelect, ref }: SceneProps) {
  const { boxes, width, depth, levels, height } = useMemo(() => layOut(units), [units]);
  const radius = Math.hypot(width, height, depth) / 2;
  const distance = (radius / Math.sin((VIEW_ANGLE / 2) * (Math.PI / 180))) * 1.05;
  const start = new Vector3(0.6, 0.35, 1).setLength(distance);
  return (
    <Canvas
      // Draws only when something changes, instead of 60 times a second: saves battery.
      frameloop="demand"
      shadows="percentage"
      camera={{
        fov: VIEW_ANGLE,
        position: [start.x, start.y + height / 2, start.z],
        far: distance * 6,
      }}
    >
      <ambientLight intensity={1.6} />
      <directionalLight
        castShadow
        intensity={2.2}
        position={[radius, height + radius * 1.5, radius * 1.4]}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-radius * 1.6}
        shadow-camera-right={radius * 1.6}
        shadow-camera-top={radius * 1.6}
        shadow-camera-bottom={-radius * 1.6}
        shadow-camera-far={radius * 8}
        shadow-normalBias={0.05}
      />
      <mesh receiveShadow rotation-x={-Math.PI / 2} position-y={-0.21}>
        <circleGeometry args={[radius * 1.7, 64]} />
        <meshStandardMaterial color="#b9d3bd" />
      </mesh>
      {boxes.map((box) => (
        <UnitBox
          key={box.unit.id}
          box={box}
          detailed={boxes.length <= MOST_WITH_DETAILS}
          selected={box.unit.id === selectedId}
          onSelect={onSelect}
        />
      ))}
      {/* The floors between the units, and the roof. */}
      {Array.from({ length: levels + 1 }, (_, level) => (
        <mesh key={level} castShadow receiveShadow position-y={level * FLOOR_HEIGHT - 0.1}>
          <boxGeometry args={[width + 0.4, 0.2, depth + 0.4]} />
          <meshStandardMaterial color="#f4f1ea" />
        </mesh>
      ))}
      <mesh castShadow position={[-width / 4, height + 0.6, 0]}>
        <boxGeometry args={[1.8, 1.2, 1.8]} />
        <meshStandardMaterial color="#d8d2c4" />
      </mesh>
      <Controls ref={ref} height={height} distance={distance} />
    </Canvas>
  );
}

interface UnitBoxProps {
  box: Box;
  detailed: boolean;
  selected: boolean;
  onSelect: (id: string) => void;
}

function UnitBox({ box, detailed, selected, onSelect }: UnitBoxProps) {
  const { unit, x, y, z, width, depth, side } = box;
  const { color } = unitStatus[unit.status];
  const select = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation(); // not the units behind it as well
    if (event.delta < 6) onSelect(unit.id); // further than this was turning, not clicking
  };
  return (
    <group
      position={[x, y, z]}
      rotation-y={side === 1 ? 0 : Math.PI}
      scale={selected ? [1, 1, 1.12] : 1}
      onClick={select}
    >
      <mesh castShadow receiveShadow>
        <boxGeometry args={[width - 0.08, FLOOR_HEIGHT - 0.2, depth]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={selected ? 0.6 : 0}
        />
      </mesh>
      {detailed && (
        <group position-z={depth / 2 + 0.01}>
          <Pane x={-width * 0.32} unit={unit} />
          <Pane x={width * 0.32} unit={unit} />
          <DoorNumber text={unit.doorNumber} />
        </group>
      )}
    </group>
  );
}

/** A window; the light is on where someone lives. */
function Pane({ x, unit }: { x: number; unit: Unit }) {
  const lit = unit.status !== 'vacant';
  return (
    <mesh position={[x, 0.15, 0]}>
      <planeGeometry args={[0.7, 1.1]} />
      <meshStandardMaterial
        color={lit ? '#fde68a' : '#64748b'}
        emissive={lit ? '#fbbf24' : '#000000'}
        emissiveIntensity={0.35}
      />
    </mesh>
  );
}

/** 3D has no text of its own, so the number is drawn on a small picture first. */
function DoorNumber({ text }: { text: string }) {
  const texture = useMemo(() => {
    const picture = document.createElement('canvas');
    picture.width = 256;
    picture.height = 128;
    const pen = picture.getContext('2d');
    if (pen) {
      pen.fillStyle = '#ffffff';
      pen.fillRect(0, 0, 256, 128);
      pen.fillStyle = '#17211b';
      pen.font = 'bold 84px system-ui, sans-serif';
      pen.textAlign = 'center';
      pen.textBaseline = 'middle';
      pen.fillText(text, 128, 70, 236); // squeezed if it is longer than the plate
    }
    const result = new CanvasTexture(picture);
    result.colorSpace = SRGBColorSpace;
    return result;
  }, [text]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <mesh position={[0, 0.15, 0]}>
      <planeGeometry args={[0.96, 0.48]} />
      <meshBasicMaterial map={texture} />
    </mesh>
  );
}

interface ControlsProps {
  height: number;
  distance: number;
  ref: Ref<SceneHandle>;
}

/** Drag to turn. Up and down on a touch screen still scrolls the page. */
function Controls({ height, distance, ref }: ControlsProps) {
  const camera = useThree((state) => state.camera);
  const canvas = useThree((state) => state.gl.domElement);
  const invalidate = useThree((state) => state.invalidate);
  const controls = useRef<OrbitControls | null>(null);

  useEffect(() => {
    const orbit = new OrbitControls(camera, canvas);
    orbit.target.set(0, height / 2, 0);
    orbit.enablePan = false;
    orbit.enableZoom = false; // the wheel scrolls the page; there are buttons for this
    orbit.minDistance = distance * 0.4;
    orbit.maxDistance = distance * 1.6;
    orbit.maxPolarAngle = Math.PI / 2 - 0.03; // never below the ground
    orbit.domElement!.style.touchAction = 'pan-y';
    orbit.addEventListener('change', () => invalidate());
    orbit.update();
    controls.current = orbit;
    return () => orbit.dispose();
  }, [camera, canvas, invalidate, height, distance]);

  useImperativeHandle(ref, () => {
    const move = (change: (fromTarget: Vector3) => void) => {
      const orbit = controls.current;
      if (!orbit) return;
      const fromTarget = orbit.object.position.clone().sub(orbit.target);
      change(fromTarget);
      orbit.object.position.copy(orbit.target).add(fromTarget);
      orbit.update(); // also keeps it between the nearest and furthest distance
    };
    return {
      turn: (degrees) => move((v) => v.applyAxisAngle(UP, (degrees * Math.PI) / 180)),
      zoom: (factor) => move((v) => v.multiplyScalar(factor)),
    };
  }, []);
  return null;
}
