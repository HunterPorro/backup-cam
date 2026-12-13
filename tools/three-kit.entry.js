// The parts of three.js that the landing page's garage scene uses, bundled
// into one small module: vendor/three/three-kit.js. Rebuild after changing
// this list (three r187, from npm):
//
//   npx esbuild tools/three-kit.entry.js --bundle --format=esm --minify \
//     --legal-comments=eof --outfile=vendor/three/three-kit.js
//
// with `three` installed next to it (npm i --no-save three@0.187.0 esbuild).
export {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, PlaneGeometry, CircleGeometry, RingGeometry,
  MeshStandardMaterial, MeshBasicMaterial, ShaderMaterial, ShadowMaterial, DirectionalLight, HemisphereLight,
  CanvasTexture, DataTexture, Vector2, Vector3, Box3, Color, MathUtils, Fog, Clock,
  ACESFilmicToneMapping, AgXToneMapping, NeutralToneMapping, SRGBColorSpace, EquirectangularReflectionMapping,
  PCFSoftShadowMap, VSMShadowMap, DoubleSide, AdditiveBlending, NormalBlending, PMREMGenerator,
  LinearMipmapLinearFilter, RepeatWrapping, CubicBezierCurve3, QuadraticBezierCurve3,
} from 'three';
export { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
export { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
export { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
