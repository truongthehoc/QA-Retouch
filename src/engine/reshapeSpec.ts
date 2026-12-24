import type { FaceRecord, PortraitState, ReshapeParams } from "../schemas/editState";

/**
 * SINGLE SOURCE OF TRUTH — QA-Retouch Face Reshape / Liquify (v1.1)
 *
 * Mirrors SPEC.md §6.4 with tightened anti-background-distortion tuning:
 *  - All distances & radii are normalized by isotropic `faceWidth` (aspect-corrected),
 *    never hardcoded pixels, ensuring parity between Preview (1280px) and Export (full-res).
 *  - Inward-biased cheek/jaw anchors + compact (1 - r^2)^3 falloff + outward directional
 *    damping prevent pulling nearby background details (lanterns, door frames, hair).
 *  - Shader performs inverse UV mapping so Reshape always precedes Color/Makeup.
 */
export const RESHAPE_CONSTANTS = {
  MAX_WARP_POINTS: 40, // 4 faces x 10 control points
  JAW_RADIUS_RATIO: 0.24,
  JAW_STRENGTH: 0.068,
  CHEEK_RADIUS_RATIO: 0.22,
  CHEEK_STRENGTH: 0.055,
  // Slight inward bias keeps the warp peak on the cheek/jaw silhouette instead of the background
  CONTOUR_INWARD_BIAS: 0.16,
  EYE_RADIUS_RATIO: 0.125,
  EYE_STRENGTH: 0.26,
  NOSE_RADIUS_RATIO: 0.085,
  NOSE_STRENGTH: 0.048,
  SMILE_RADIUS_RATIO: 0.075,
  SMILE_STRENGTH: 0.036,
} as const;

export function createDefaultReshapeParams(): ReshapeParams {
  return {
    jawSlim: 0,
    cheekSlim: 0,
    eyeEnlarge: 0,
    noseNarrow: 0,
    smileLift: 0,
  };
}

export interface ReshapeWarpUniforms {
  count: number;
  /** packed vec2 centers in isotropic space [cx, cy] */
  centers: Float32Array;
  /**
   * packed vec4 params:
   *  - mode 0 (displacement): [dx_iso, dy, radius, 0.0]
   *  - mode 1 (radialEnlarge): [strength, 0.0, radius, 1.0]
   *  - mode 2 (contourSlim with outward background lock): [dx_iso, dy, radius, 2.0]
   */
  params: Float32Array;
}

function getEffectiveParams(
  faceId: number,
  reshape: PortraitState["reshape"]
): ReshapeParams {
  const override = reshape.perFaceOverrides[String(faceId)];
  return override ?? reshape.global;
}

export function buildReshapeWarpUniforms(
  faces: FaceRecord[],
  reshape: PortraitState["reshape"] | null,
  imageAspect: number,
  selectedFaceId: number | null
): ReshapeWarpUniforms {
  const centers = new Float32Array(RESHAPE_CONSTANTS.MAX_WARP_POINTS * 2);
  const params = new Float32Array(RESHAPE_CONSTANTS.MAX_WARP_POINTS * 4);
  if (!reshape || !reshape.enabled || faces.length === 0) {
    return { count: 0, centers, params };
  }

  let count = 0;
  const pushDisplacement = (
    cx: number,
    cy: number,
    dx: number,
    dy: number,
    radius: number,
    mode: 0 | 2 = 0
  ) => {
    if (count >= RESHAPE_CONSTANTS.MAX_WARP_POINTS) return;
    if (Math.hypot(dx, dy) < 1e-6) return;
    centers[count * 2 + 0] = cx * imageAspect;
    centers[count * 2 + 1] = cy;
    params[count * 4 + 0] = dx * imageAspect;
    params[count * 4 + 1] = dy;
    params[count * 4 + 2] = radius;
    params[count * 4 + 3] = mode;
    count++;
  };

  const pushRadial = (cx: number, cy: number, strength: number, radius: number) => {
    if (count >= RESHAPE_CONSTANTS.MAX_WARP_POINTS) return;
    if (Math.abs(strength) < 1e-5) return;
    centers[count * 2 + 0] = cx * imageAspect;
    centers[count * 2 + 1] = cy;
    params[count * 4 + 0] = strength;
    params[count * 4 + 1] = 0.0;
    params[count * 4 + 2] = radius;
    params[count * 4 + 3] = 1.0; // radial enlarge
    count++;
  };

  const normDir = (vx: number, vy: number): [number, number] => {
    const len = Math.hypot(vx, vy);
    if (len < 1e-5) return [0, 0];
    return [vx / len, vy / len];
  };

  for (const face of faces) {
    if (
      reshape.applyMode === "selected" &&
      selectedFaceId !== null &&
      face.faceId !== selectedFaceId
    ) {
      continue;
    }

    const p = getEffectiveParams(face.faceId, reshape);
    const lm = face.landmarksSampleNorm;
    const wf = Math.max(face.bboxNorm[2] * imageAspect, 0.05);
    const centerX = lm.noseTip[0];
    const bias = RESHAPE_CONSTANTS.CONTOUR_INWARD_BIAS;

    // 1. Jaw Slim (mode 2: outward directional damping protects background/neck/collar)
    if (Math.abs(p.jawSlim) > 0.001) {
      const r = wf * RESHAPE_CONSTANTS.JAW_RADIUS_RATIO;
      const amt = p.jawSlim * RESHAPE_CONSTANTS.JAW_STRENGTH * face.bboxNorm[2];
      const lcx = lm.leftJaw[0] + (centerX - lm.leftJaw[0]) * bias;
      const rcx = lm.rightJaw[0] + (centerX - lm.rightJaw[0]) * bias;
      const [ldx, ldy] = normDir(centerX - lm.leftJaw[0], (lm.chinBottom[1] - lm.leftJaw[1]) * 0.2);
      const [rdx, rdy] = normDir(centerX - lm.rightJaw[0], (lm.chinBottom[1] - lm.rightJaw[1]) * 0.2);
      pushDisplacement(lcx, lm.leftJaw[1], ldx * amt, ldy * amt, r, 2);
      pushDisplacement(rcx, lm.rightJaw[1], rdx * amt, rdy * amt, r, 2);
    }

    // 2. Cheek Slim (mode 2: outward directional damping protects lanterns/frames/ears)
    if (Math.abs(p.cheekSlim) > 0.001) {
      const r = wf * RESHAPE_CONSTANTS.CHEEK_RADIUS_RATIO;
      const amt = p.cheekSlim * RESHAPE_CONSTANTS.CHEEK_STRENGTH * face.bboxNorm[2];
      const lcx = lm.leftCheek[0] + (centerX - lm.leftCheek[0]) * bias;
      const rcx = lm.rightCheek[0] + (centerX - lm.rightCheek[0]) * bias;
      const [ldx, ldy] = normDir(centerX - lm.leftCheek[0], 0);
      const [rdx, rdy] = normDir(centerX - lm.rightCheek[0], 0);
      pushDisplacement(lcx, lm.leftCheek[1], ldx * amt, ldy * amt, r, 2);
      pushDisplacement(rcx, lm.rightCheek[1], rdx * amt, rdy * amt, r, 2);
    }

    // 3. Eye Enlarge (tight radial pinch inside orbital region, avoids bending glasses rim)
    if (Math.abs(p.eyeEnlarge) > 0.001) {
      const r = wf * RESHAPE_CONSTANTS.EYE_RADIUS_RATIO;
      const k = p.eyeEnlarge * RESHAPE_CONSTANTS.EYE_STRENGTH;
      pushRadial(lm.leftEyeCenter[0], lm.leftEyeCenter[1], k, r);
      pushRadial(lm.rightEyeCenter[0], lm.rightEyeCenter[1], k, r);
    }

    // 4. Nose Narrow
    if (Math.abs(p.noseNarrow) > 0.001) {
      const r = wf * RESHAPE_CONSTANTS.NOSE_RADIUS_RATIO;
      const amt = p.noseNarrow * RESHAPE_CONSTANTS.NOSE_STRENGTH * face.bboxNorm[2];
      const [ldx, ldy] = normDir(lm.noseTip[0] - lm.leftNoseWing[0], 0);
      const [rdx, rdy] = normDir(lm.noseTip[0] - lm.rightNoseWing[0], 0);
      pushDisplacement(lm.leftNoseWing[0], lm.leftNoseWing[1], ldx * amt, ldy * amt, r, 2);
      pushDisplacement(lm.rightNoseWing[0], lm.rightNoseWing[1], rdx * amt, rdy * amt, r, 2);
    }

    // 5. Smile Lift (pull corners slightly upward and outward)
    if (Math.abs(p.smileLift) > 0.001) {
      const r = wf * RESHAPE_CONSTANTS.SMILE_RADIUS_RATIO;
      const amt = p.smileLift * RESHAPE_CONSTANTS.SMILE_STRENGTH * face.bboxNorm[2];
      pushDisplacement(lm.mouthLeft[0], lm.mouthLeft[1], -amt * 0.2, -amt, r, 0);
      pushDisplacement(lm.mouthRight[0], lm.mouthRight[1], amt * 0.2, -amt, r, 0);
    }
  }

  return { count, centers, params };
}
