import type { FaceRecord, PortraitState, ReshapeParams } from "../schemas/editState";

/**
 * SINGLE SOURCE OF TRUTH — QA-Retouch Face Reshape / Liquify (v1.0)
 *
 * Mirrors SPEC.md §6.4:
 *  - All distances & radii are normalized by isotropic `faceWidth` (aspect-corrected),
 *    never hardcoded pixels, ensuring parity between Preview (1280px) and Export (full-res).
 *  - Shader performs inverse UV mapping so Reshape always precedes Color/Makeup.
 */
export const RESHAPE_CONSTANTS = {
  MAX_WARP_POINTS: 40, // 4 faces x 10 control points
  JAW_RADIUS_RATIO: 0.35,
  JAW_STRENGTH: 0.11,
  CHEEK_RADIUS_RATIO: 0.32,
  CHEEK_STRENGTH: 0.09,
  EYE_RADIUS_RATIO: 0.16,
  EYE_STRENGTH: 0.36,
  NOSE_RADIUS_RATIO: 0.12,
  NOSE_STRENGTH: 0.065,
  SMILE_RADIUS_RATIO: 0.10,
  SMILE_STRENGTH: 0.045,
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
  /** packed vec4 params [dx_or_k, dy, radius, mode] (mode: 0=displacement, 1=radialEnlarge) */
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
    radius: number
  ) => {
    if (count >= RESHAPE_CONSTANTS.MAX_WARP_POINTS) return;
    if (Math.hypot(dx, dy) < 1e-6) return;
    centers[count * 2 + 0] = cx * imageAspect;
    centers[count * 2 + 1] = cy;
    params[count * 4 + 0] = dx * imageAspect;
    params[count * 4 + 1] = dy;
    params[count * 4 + 2] = radius;
    params[count * 4 + 3] = 0.0; // displacement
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
    // Isotropic face width
    const wf = Math.max(face.bboxNorm[2] * imageAspect, 0.05);
    const centerX = lm.noseTip[0];

    // 1. Jaw Slim (pull contour inward toward chin-nose axis -> inverse sample outward)
    if (Math.abs(p.jawSlim) > 0.001) {
      const r = wf * RESHAPE_CONSTANTS.JAW_RADIUS_RATIO;
      const amt = p.jawSlim * RESHAPE_CONSTANTS.JAW_STRENGTH * face.bboxNorm[2];
      const [ldx, ldy] = normDir(centerX - lm.leftJaw[0], (lm.chinBottom[1] - lm.leftJaw[1]) * 0.25);
      const [rdx, rdy] = normDir(centerX - lm.rightJaw[0], (lm.chinBottom[1] - lm.rightJaw[1]) * 0.25);
      pushDisplacement(lm.leftJaw[0], lm.leftJaw[1], ldx * amt, ldy * amt, r);
      pushDisplacement(lm.rightJaw[0], lm.rightJaw[1], rdx * amt, rdy * amt, r);
    }

    // 2. Cheek Slim
    if (Math.abs(p.cheekSlim) > 0.001) {
      const r = wf * RESHAPE_CONSTANTS.CHEEK_RADIUS_RATIO;
      const amt = p.cheekSlim * RESHAPE_CONSTANTS.CHEEK_STRENGTH * face.bboxNorm[2];
      const [ldx, ldy] = normDir(centerX - lm.leftCheek[0], 0);
      const [rdx, rdy] = normDir(centerX - lm.rightCheek[0], 0);
      pushDisplacement(lm.leftCheek[0], lm.leftCheek[1], ldx * amt, ldy * amt, r);
      pushDisplacement(lm.rightCheek[0], lm.rightCheek[1], rdx * amt, rdy * amt, r);
    }

    // 3. Eye Enlarge (radial pinch around iris centers)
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
      pushDisplacement(lm.leftNoseWing[0], lm.leftNoseWing[1], ldx * amt, ldy * amt, r);
      pushDisplacement(lm.rightNoseWing[0], lm.rightNoseWing[1], rdx * amt, rdy * amt, r);
    }

    // 5. Smile Lift (pull corners slightly upward and outward)
    if (Math.abs(p.smileLift) > 0.001) {
      const r = wf * RESHAPE_CONSTANTS.SMILE_RADIUS_RATIO;
      const amt = p.smileLift * RESHAPE_CONSTANTS.SMILE_STRENGTH * face.bboxNorm[2];
      pushDisplacement(lm.mouthLeft[0], lm.mouthLeft[1], -amt * 0.25, -amt, r);
      pushDisplacement(lm.mouthRight[0], lm.mouthRight[1], amt * 0.25, -amt, r);
    }
  }

  return { count, centers, params };
}
