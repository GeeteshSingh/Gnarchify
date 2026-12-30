// Feasibility spike: React 19 + @react-three/fiber 9 + three 0.188, one lit mesh.
// Bundled by measure.mjs with esbuild (minified, esm) to measure the real lazy-chunk cost.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas, useFrame } from '@react-three/fiber';

let first = false;
function Orb() {
  const ref = React.useRef();
  useFrame((state, delta) => {
    if (ref.current) ref.current.rotation.y += delta;
    if (!first) { first = true; window.__firstFrame = performance.now(); }
  });
  return (
    <mesh ref={ref}>
      <icosahedronGeometry args={[1, 1]} />
      <meshStandardMaterial color="#6fe7d0" roughness={0.3} metalness={0.6} />
    </mesh>
  );
}

function App() {
  return (
    <Canvas camera={{ position: [0, 0, 3.4], fov: 40 }}>
      <ambientLight intensity={0.6} />
      <directionalLight position={[-2, 3, 2]} intensity={1.4} />
      <Orb />
    </Canvas>
  );
}

createRoot(document.getElementById('root')).render(<App />);
