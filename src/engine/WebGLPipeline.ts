import vertexShaderSource from "./shaders/pass_output.vert?raw";
import fragmentShaderSource from "./shaders/pass_color.frag?raw";
import { buildCurveLutTextureData } from "./CurveEvaluator";
import { COLOR_CONSTANTS, HSL_BANDS } from "./colorSpec";
import { createIdentityLut3D, type ParsedLut3D } from "./LutLoader";
import { buildReshapeWarpUniforms } from "./reshapeSpec";
import type { ColorState, FaceRecord, PortraitState } from "../schemas/editState";

export interface RenderParams {
  compareMode: "split" | "single";
  splitPosition: number;
  showOriginal: boolean;
  zoom: number;
  panX: number;
  panY: number;
  color: ColorState | null;
  reshape: PortraitState["reshape"] | null;
  faces: FaceRecord[];
  selectedFaceId: number | null;
}

export interface HistogramData {
  red: Uint32Array;
  green: Uint32Array;
  blue: Uint32Array;
  luma: Uint32Array;
  maxRgb: number;
  maxLuma: number;
  totalPixels: number;
  shadowClipPct: number;
  highlightClipPct: number;
  meanLuma: number;
}

const HIST_SIZE = 160;

export class WebGLPipeline {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private texture: WebGLTexture | null = null;
  private curveTexture: WebGLTexture;
  private lut3dTexture: WebGLTexture;
  private histFbo: WebGLFramebuffer | null = null;
  private histTexture: WebGLTexture | null = null;
  private histBuffer = new Uint8Array(HIST_SIZE * HIST_SIZE * 4);
  private lutSize = 2;
  private lutDomainMin: [number, number, number] = [0, 0, 0];
  private lutDomainMax: [number, number, number] = [1, 1, 1];
  private lastCurveKey = "";
  private imageWidth = 1;
  private imageHeight = 1;
  private hasTexture = false;

  // Uniform locations
  private uScale: WebGLUniformLocation | null;
  private uPan: WebGLUniformLocation | null;
  private uImage: WebGLUniformLocation | null;
  private uCurveLut: WebGLUniformLocation | null;
  private uLut3d: WebGLUniformLocation | null;
  private uViewportSize: WebGLUniformLocation | null;
  private uSplitX: WebGLUniformLocation | null;
  private uCompareMode: WebGLUniformLocation | null;
  private uShowOriginal: WebGLUniformLocation | null;

  private uColorEnabled: WebGLUniformLocation | null;
  private uTemperature: WebGLUniformLocation | null;
  private uTint: WebGLUniformLocation | null;
  private uExposure: WebGLUniformLocation | null;
  private uContrast: WebGLUniformLocation | null;
  private uHighlights: WebGLUniformLocation | null;
  private uShadows: WebGLUniformLocation | null;
  private uWhites: WebGLUniformLocation | null;
  private uBlacks: WebGLUniformLocation | null;
  private uHsl: WebGLUniformLocation | null;
  private uLutEnabled: WebGLUniformLocation | null;
  private uLutIntensity: WebGLUniformLocation | null;
  private uLutSize: WebGLUniformLocation | null;
  private uLutDomainMin: WebGLUniformLocation | null;
  private uLutDomainMax: WebGLUniformLocation | null;

  private uVibrance: WebGLUniformLocation | null;
  private uSaturation: WebGLUniformLocation | null;
  private uDehaze: WebGLUniformLocation | null;
  private uSharpen: WebGLUniformLocation | null;
  private uClarity: WebGLUniformLocation | null;
  private uNoiseReduction: WebGLUniformLocation | null;
  private uLensDistortion: WebGLUniformLocation | null;
  private uChromaticAberration: WebGLUniformLocation | null;
  private uVignette: WebGLUniformLocation | null;

  private uCgShadows: WebGLUniformLocation | null;
  private uCgMidtones: WebGLUniformLocation | null;
  private uCgHighlights: WebGLUniformLocation | null;
  private uCgBlending: WebGLUniformLocation | null;
  private uCgBalance: WebGLUniformLocation | null;

  private uFxGrainAmount: WebGLUniformLocation | null;
  private uFxGrainSize: WebGLUniformLocation | null;
  private uFxGrainRoughness: WebGLUniformLocation | null;
  private uFxGlow: WebGLUniformLocation | null;
  private uFxFade: WebGLUniformLocation | null;

  private uCalShadowTint: WebGLUniformLocation | null;
  private uCalRed: WebGLUniformLocation | null;
  private uCalGreen: WebGLUniformLocation | null;
  private uCalBlue: WebGLUniformLocation | null;

  private uReshapeEnabled: WebGLUniformLocation | null;
  private uImageAspect: WebGLUniformLocation | null;
  private uNumWarpPoints: WebGLUniformLocation | null;
  private uWarpCenters: WebGLUniformLocation | null;
  private uWarpParams: WebGLUniformLocation | null;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      throw new Error("Trình duyệt/WebView không hỗ trợ WebGL2.");
    }
    this.gl = gl;

    const vert = this.compileShader(gl.VERTEX_SHADER, vertexShaderSource);
    const frag = this.compileShader(gl.FRAGMENT_SHADER, fragmentShaderSource);
    this.program = this.linkProgram(vert, frag);
    gl.deleteShader(vert);
    gl.deleteShader(frag);

    const vao = gl.createVertexArray();
    if (!vao) throw new Error("Không thể tạo VAO WebGL2.");
    this.vao = vao;
    gl.bindVertexArray(vao);

    const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    // 1D Curve LUT texture (256x1 RGBA)
    const curveTex = gl.createTexture();
    if (!curveTex) throw new Error("Không thể tạo texture Curve LUT.");
    this.curveTexture = curveTex;
    gl.bindTexture(gl.TEXTURE_2D, curveTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const identityCurve = new Uint8Array(COLOR_CONSTANTS.CURVE_LUT_SIZE * 4);
    for (let i = 0; i < COLOR_CONSTANTS.CURVE_LUT_SIZE; i++) {
      identityCurve[i * 4 + 0] = i;
      identityCurve[i * 4 + 1] = i;
      identityCurve[i * 4 + 2] = i;
      identityCurve[i * 4 + 3] = i;
    }
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      COLOR_CONSTANTS.CURVE_LUT_SIZE,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      identityCurve
    );
    gl.bindTexture(gl.TEXTURE_2D, null);

    // 3D LUT texture (initialized with 2x2x2 identity)
    const lutTex = gl.createTexture();
    if (!lutTex) throw new Error("Không thể tạo texture 3D LUT.");
    this.lut3dTexture = lutTex;
    this.setLut3D(createIdentityLut3D());

    // Look up uniform locations
    this.uScale = gl.getUniformLocation(this.program, "u_scale");
    this.uPan = gl.getUniformLocation(this.program, "u_pan");
    this.uImage = gl.getUniformLocation(this.program, "u_image");
    this.uCurveLut = gl.getUniformLocation(this.program, "u_curveLut");
    this.uLut3d = gl.getUniformLocation(this.program, "u_lut3d");
    this.uViewportSize = gl.getUniformLocation(this.program, "u_viewportSize");
    this.uSplitX = gl.getUniformLocation(this.program, "u_splitX");
    this.uCompareMode = gl.getUniformLocation(this.program, "u_compareMode");
    this.uShowOriginal = gl.getUniformLocation(this.program, "u_showOriginal");

    this.uColorEnabled = gl.getUniformLocation(this.program, "u_colorEnabled");
    this.uTemperature = gl.getUniformLocation(this.program, "u_temperature");
    this.uTint = gl.getUniformLocation(this.program, "u_tint");
    this.uExposure = gl.getUniformLocation(this.program, "u_exposure");
    this.uContrast = gl.getUniformLocation(this.program, "u_contrast");
    this.uHighlights = gl.getUniformLocation(this.program, "u_highlights");
    this.uShadows = gl.getUniformLocation(this.program, "u_shadows");
    this.uWhites = gl.getUniformLocation(this.program, "u_whites");
    this.uBlacks = gl.getUniformLocation(this.program, "u_blacks");
    this.uHsl = gl.getUniformLocation(this.program, "u_hsl[0]");
    this.uLutEnabled = gl.getUniformLocation(this.program, "u_lutEnabled");
    this.uLutIntensity = gl.getUniformLocation(this.program, "u_lutIntensity");
    this.uLutSize = gl.getUniformLocation(this.program, "u_lutSize");
    this.uLutDomainMin = gl.getUniformLocation(this.program, "u_lutDomainMin");
    this.uLutDomainMax = gl.getUniformLocation(this.program, "u_lutDomainMax");

    this.uVibrance = gl.getUniformLocation(this.program, "u_vibrance");
    this.uSaturation = gl.getUniformLocation(this.program, "u_saturation");
    this.uDehaze = gl.getUniformLocation(this.program, "u_dehaze");
    this.uSharpen = gl.getUniformLocation(this.program, "u_sharpen");
    this.uClarity = gl.getUniformLocation(this.program, "u_clarity");
    this.uNoiseReduction = gl.getUniformLocation(this.program, "u_noiseReduction");
    this.uLensDistortion = gl.getUniformLocation(this.program, "u_lensDistortion");
    this.uChromaticAberration = gl.getUniformLocation(this.program, "u_chromaticAberration");
    this.uVignette = gl.getUniformLocation(this.program, "u_vignette");

    this.uCgShadows = gl.getUniformLocation(this.program, "u_cgShadows");
    this.uCgMidtones = gl.getUniformLocation(this.program, "u_cgMidtones");
    this.uCgHighlights = gl.getUniformLocation(this.program, "u_cgHighlights");
    this.uCgBlending = gl.getUniformLocation(this.program, "u_cgBlending");
    this.uCgBalance = gl.getUniformLocation(this.program, "u_cgBalance");

    this.uFxGrainAmount = gl.getUniformLocation(this.program, "u_fxGrainAmount");
    this.uFxGrainSize = gl.getUniformLocation(this.program, "u_fxGrainSize");
    this.uFxGrainRoughness = gl.getUniformLocation(this.program, "u_fxGrainRoughness");
    this.uFxGlow = gl.getUniformLocation(this.program, "u_fxGlow");
    this.uFxFade = gl.getUniformLocation(this.program, "u_fxFade");

    this.uCalShadowTint = gl.getUniformLocation(this.program, "u_calShadowTint");
    this.uCalRed = gl.getUniformLocation(this.program, "u_calRed");
    this.uCalGreen = gl.getUniformLocation(this.program, "u_calGreen");
    this.uCalBlue = gl.getUniformLocation(this.program, "u_calBlue");

    this.uReshapeEnabled = gl.getUniformLocation(this.program, "u_reshapeEnabled");
    this.uImageAspect = gl.getUniformLocation(this.program, "u_imageAspect");
    this.uNumWarpPoints = gl.getUniformLocation(this.program, "u_numWarpPoints");
    this.uWarpCenters = gl.getUniformLocation(this.program, "u_warpCenters[0]");
    this.uWarpParams = gl.getUniformLocation(this.program, "u_warpParams[0]");

    gl.clearColor(0.071, 0.071, 0.078, 1.0);
  }

  private compileShader(type: number, source: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(type);
    if (!shader) throw new Error("Không thể tạo shader WebGL2.");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Lỗi biên dịch shader: ${log}`);
    }
    return shader;
  }

  private linkProgram(vert: WebGLShader, frag: WebGLShader): WebGLProgram {
    const gl = this.gl;
    const program = gl.createProgram();
    if (!program) throw new Error("Không thể tạo WebGLProgram.");
    gl.attachShader(program, vert);
    gl.attachShader(program, frag);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`Lỗi link program: ${log}`);
    }
    return program;
  }

  public setImage(source: HTMLImageElement | ImageBitmap): void {
    const gl = this.gl;
    if (!this.texture) {
      this.texture = gl.createTexture();
    }
    this.imageWidth = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
    this.imageHeight = source instanceof HTMLImageElement ? source.naturalHeight : source.height;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.hasTexture = true;
  }

  public setLut3D(lut: ParsedLut3D): void {
    const gl = this.gl;
    this.lutSize = lut.size;
    this.lutDomainMin = lut.domainMin;
    this.lutDomainMax = lut.domainMax;

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, this.lut3dTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.RGBA,
      lut.size,
      lut.size,
      lut.size,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      lut.data
    );
    gl.bindTexture(gl.TEXTURE_3D, null);
    gl.activeTexture(gl.TEXTURE0);
  }

  private uploadCurvesIfNeeded(curves: ColorState["curves"]): void {
    const key = JSON.stringify(curves);
    if (key === this.lastCurveKey) return;
    this.lastCurveKey = key;

    const gl = this.gl;
    const data = buildCurveLutTextureData(curves);
    gl.bindTexture(gl.TEXTURE_2D, this.curveTexture);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      COLOR_CONSTANTS.CURVE_LUT_SIZE,
      1,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      data
    );
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  public clearTexture(): void {
    this.hasTexture = false;
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }

  public resize(): boolean {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const displayW = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const displayH = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== displayW || this.canvas.height !== displayH) {
      this.canvas.width = displayW;
      this.canvas.height = displayH;
      return true;
    }
    return false;
  }

  private ensureHistogramFbo(): boolean {
    if (this.histFbo && this.histTexture) return true;
    const gl = this.gl;
    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) {
      if (tex) gl.deleteTexture(tex);
      if (fbo) gl.deleteFramebuffer(fbo);
      return false;
    }
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      HIST_SIZE,
      HIST_SIZE,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0
    );
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (!complete) {
      gl.deleteTexture(tex);
      gl.deleteFramebuffer(fbo);
      return false;
    }
    this.histTexture = tex;
    this.histFbo = fbo;
    return true;
  }

  private bindRenderUniforms(
    params: RenderParams,
    scaleX: number,
    scaleY: number,
    panNdcX: number,
    panNdcY: number,
    vw: number,
    vh: number,
    compareMode: number,
    imgAspect: number
  ): void {
    const gl = this.gl;

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    // Texture unit 0: source proxy image
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(this.uImage, 0);

    // Texture unit 1: 1D Curve LUT (256x1)
    if (params.color) {
      this.uploadCurvesIfNeeded(params.color.curves);
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.curveTexture);
    gl.uniform1i(this.uCurveLut, 1);

    // Texture unit 2: 3D LUT (.cube)
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, this.lut3dTexture);
    gl.uniform1i(this.uLut3d, 2);

    // Viewport uniforms
    gl.uniform2f(this.uScale, scaleX, scaleY);
    gl.uniform2f(this.uPan, panNdcX, panNdcY);
    gl.uniform2f(this.uViewportSize, vw, vh);
    gl.uniform1f(this.uSplitX, params.splitPosition);
    gl.uniform1i(this.uCompareMode, compareMode);
    gl.uniform1i(this.uShowOriginal, params.showOriginal ? 1 : 0);

    // Stage 0: Reshape inverse warp uniforms
    const warp = buildReshapeWarpUniforms(
      params.faces,
      params.reshape,
      imgAspect,
      params.selectedFaceId
    );
    gl.uniform1i(this.uReshapeEnabled, warp.count > 0 ? 1 : 0);
    gl.uniform1f(this.uImageAspect, imgAspect);
    gl.uniform1i(this.uNumWarpPoints, warp.count);
    if (warp.count > 0) {
      gl.uniform2fv(this.uWarpCenters, warp.centers);
      gl.uniform4fv(this.uWarpParams, warp.params);
    }

    // Color uniforms
    const c = params.color;
    if (c && c.enabled) {
      gl.uniform1i(this.uColorEnabled, 1);
      gl.uniform1f(this.uTemperature, c.whiteBalance.temperature);
      gl.uniform1f(this.uTint, c.whiteBalance.tint);
      gl.uniform1f(this.uExposure, c.basic.exposure);
      gl.uniform1f(this.uContrast, c.basic.contrast);
      gl.uniform1f(this.uHighlights, c.basic.highlights);
      gl.uniform1f(this.uShadows, c.basic.shadows);
      gl.uniform1f(this.uWhites, c.basic.whites ?? 0);
      gl.uniform1f(this.uBlacks, c.basic.blacks ?? 0);

      const hslData = new Float32Array(24);
      HSL_BANDS.forEach((band, i) => {
        const vals = c.hsl[band.key];
        hslData[i * 3 + 0] = vals.hue;
        hslData[i * 3 + 1] = vals.sat;
        hslData[i * 3 + 2] = vals.lum;
      });
      gl.uniform3fv(this.uHsl, hslData);

      gl.uniform1i(this.uLutEnabled, c.lut.enabled ? 1 : 0);
      gl.uniform1f(this.uLutIntensity, c.lut.intensity);
      gl.uniform1f(this.uLutSize, this.lutSize);
      gl.uniform3f(this.uLutDomainMin, this.lutDomainMin[0], this.lutDomainMin[1], this.lutDomainMin[2]);
      gl.uniform3f(this.uLutDomainMax, this.lutDomainMax[0], this.lutDomainMax[1], this.lutDomainMax[2]);

      const presence = c.presence;
      gl.uniform1f(this.uVibrance, presence?.vibrance ?? 0);
      gl.uniform1f(this.uSaturation, presence?.saturation ?? 0);
      gl.uniform1f(this.uDehaze, presence?.dehaze ?? 0);

      const detail = c.detail;
      gl.uniform1f(this.uSharpen, detail?.sharpen ?? 0);
      gl.uniform1f(this.uClarity, detail?.clarity ?? 0);
      gl.uniform1f(this.uNoiseReduction, detail?.noiseReduction ?? 0);

      const lens = c.lens;
      gl.uniform1f(this.uLensDistortion, lens?.distortion ?? 0);
      gl.uniform1f(this.uChromaticAberration, lens?.chromaticAberration ?? 0);
      gl.uniform1f(this.uVignette, lens?.vignette ?? 0);

      const cg = c.colorGrading;
      gl.uniform3f(
        this.uCgShadows,
        cg?.shadows?.hue ?? 0,
        cg?.shadows?.sat ?? 0,
        cg?.shadows?.lum ?? 0
      );
      gl.uniform3f(
        this.uCgMidtones,
        cg?.midtones?.hue ?? 0,
        cg?.midtones?.sat ?? 0,
        cg?.midtones?.lum ?? 0
      );
      gl.uniform3f(
        this.uCgHighlights,
        cg?.highlights?.hue ?? 0,
        cg?.highlights?.sat ?? 0,
        cg?.highlights?.lum ?? 0
      );
      gl.uniform1f(this.uCgBlending, cg?.blending ?? 0.5);
      gl.uniform1f(this.uCgBalance, cg?.balance ?? 0);

      const fx = c.effects;
      gl.uniform1f(this.uFxGrainAmount, fx?.grainAmount ?? 0);
      gl.uniform1f(this.uFxGrainSize, fx?.grainSize ?? 0.35);
      gl.uniform1f(this.uFxGrainRoughness, fx?.grainRoughness ?? 0.5);
      gl.uniform1f(this.uFxGlow, fx?.glow ?? 0);
      gl.uniform1f(this.uFxFade, fx?.fade ?? 0);

      const cal = c.calibration;
      gl.uniform1f(this.uCalShadowTint, cal?.shadowTint ?? 0);
      gl.uniform2f(this.uCalRed, cal?.redHue ?? 0, cal?.redSat ?? 0);
      gl.uniform2f(this.uCalGreen, cal?.greenHue ?? 0, cal?.greenSat ?? 0);
      gl.uniform2f(this.uCalBlue, cal?.blueHue ?? 0, cal?.blueSat ?? 0);
    } else {
      gl.uniform1i(this.uColorEnabled, 0);
      gl.uniform1i(this.uLutEnabled, 0);
      gl.uniform1f(this.uVibrance, 0);
      gl.uniform1f(this.uSaturation, 0);
      gl.uniform1f(this.uDehaze, 0);
      gl.uniform1f(this.uSharpen, 0);
      gl.uniform1f(this.uClarity, 0);
      gl.uniform1f(this.uNoiseReduction, 0);
      gl.uniform1f(this.uLensDistortion, 0);
      gl.uniform1f(this.uChromaticAberration, 0);
      gl.uniform1f(this.uVignette, 0);
      gl.uniform3f(this.uCgShadows, 0, 0, 0);
      gl.uniform3f(this.uCgMidtones, 0, 0, 0);
      gl.uniform3f(this.uCgHighlights, 0, 0, 0);
      gl.uniform1f(this.uCgBlending, 0.5);
      gl.uniform1f(this.uCgBalance, 0);
      gl.uniform1f(this.uFxGrainAmount, 0);
      gl.uniform1f(this.uFxGrainSize, 0.35);
      gl.uniform1f(this.uFxGrainRoughness, 0.5);
      gl.uniform1f(this.uFxGlow, 0);
      gl.uniform1f(this.uFxFade, 0);
      gl.uniform1f(this.uCalShadowTint, 0);
      gl.uniform2f(this.uCalRed, 0, 0);
      gl.uniform2f(this.uCalGreen, 0, 0);
      gl.uniform2f(this.uCalBlue, 0, 0);
    }
  }

  public render(params: RenderParams): void {
    this.resize();
    const gl = this.gl;
    const vw = this.canvas.width;
    const vh = this.canvas.height;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, vw, vh);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (!this.hasTexture || !this.texture) return;

    const imgAspect = this.imageWidth / Math.max(this.imageHeight, 1);
    const vpAspect = vw / Math.max(vh, 1);
    let fitX = 1.0;
    let fitY = 1.0;
    if (imgAspect > vpAspect) {
      fitY = vpAspect / imgAspect;
    } else {
      fitX = imgAspect / vpAspect;
    }
    const pad = 0.94;
    const scaleX = fitX * pad * params.zoom;
    const scaleY = fitY * pad * params.zoom;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const panNdcX = (params.panX * dpr * 2) / Math.max(vw, 1);
    const panNdcY = (-params.panY * dpr * 2) / Math.max(vh, 1);

    this.bindRenderUniforms(
      params,
      scaleX,
      scaleY,
      panNdcX,
      panNdcY,
      vw,
      vh,
      params.compareMode === "split" ? 1 : 0,
      imgAspect
    );

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  /**
   * Computes a real-time 256-bin RGB + Rec.709 luminance histogram across the
   * full image (ignoring viewport zoom/pan/split crop) via a compact 160x160 FBO pass.
   */
  public computeHistogram(params: RenderParams): HistogramData | null {
    if (!this.hasTexture || !this.texture || !this.ensureHistogramFbo() || !this.histFbo) {
      return null;
    }
    const gl = this.gl;
    const imgAspect = this.imageWidth / Math.max(this.imageHeight, 1);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.histFbo);
    gl.viewport(0, 0, HIST_SIZE, HIST_SIZE);
    this.bindRenderUniforms(params, 1.0, 1.0, 0.0, 0.0, HIST_SIZE, HIST_SIZE, 0, imgAspect);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.readPixels(0, 0, HIST_SIZE, HIST_SIZE, gl.RGBA, gl.UNSIGNED_BYTE, this.histBuffer);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);

    const red = new Uint32Array(256);
    const green = new Uint32Array(256);
    const blue = new Uint32Array(256);
    const luma = new Uint32Array(256);
    const totalPixels = HIST_SIZE * HIST_SIZE;
    let shadowClip = 0;
    let highlightClip = 0;
    let lumaSum = 0;
    const buf = this.histBuffer;

    for (let i = 0; i < buf.length; i += 4) {
      const r = buf[i];
      const g = buf[i + 1];
      const b = buf[i + 2];
      const l = Math.min(255, Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b));
      red[r]++;
      green[g]++;
      blue[b]++;
      luma[l]++;
      lumaSum += l;
      if (r <= 1 && g <= 1 && b <= 1) shadowClip++;
      if (r >= 254 && g >= 254 && b >= 254) highlightClip++;
    }

    // Exclude extreme 0/255 spikes when normalizing peak height so midtones remain readable
    let maxRgb = 1;
    let maxLuma = 1;
    for (let i = 1; i < 255; i++) {
      if (red[i] > maxRgb) maxRgb = red[i];
      if (green[i] > maxRgb) maxRgb = green[i];
      if (blue[i] > maxRgb) maxRgb = blue[i];
      if (luma[i] > maxLuma) maxLuma = luma[i];
    }
    if (maxRgb <= 1) {
      maxRgb = Math.max(red[0], red[255], green[0], green[255], blue[0], blue[255], 1);
    }
    if (maxLuma <= 1) {
      maxLuma = Math.max(luma[0], luma[255], 1);
    }

    return {
      red,
      green,
      blue,
      luma,
      maxRgb,
      maxLuma,
      totalPixels,
      shadowClipPct: (shadowClip / totalPixels) * 100,
      highlightClipPct: (highlightClip / totalPixels) * 100,
      meanLuma: lumaSum / totalPixels,
    };
  }

  /**
   * Renders the full edited image (color pipeline + LUT + curves + reshape) offscreen
   * at up to `maxEdge` pixels on the longest side and returns top-down RGBA8 bytes.
   */
  public renderToRgba(
    params: RenderParams,
    maxEdge: number | null
  ): { width: number; height: number; rgba: Uint8Array } | null {
    if (!this.hasTexture || !this.texture) return null;
    const gl = this.gl;

    const maxTex = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number;
    const cap = maxEdge && maxEdge > 0 ? Math.min(maxEdge, maxTex) : maxTex;
    const longest = Math.max(this.imageWidth, this.imageHeight, 1);
    const scale = longest > cap ? cap / longest : 1.0;
    const outW = Math.max(1, Math.round(this.imageWidth * scale));
    const outH = Math.max(1, Math.round(this.imageHeight * scale));

    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) {
      if (tex) gl.deleteTexture(tex);
      if (fbo) gl.deleteFramebuffer(fbo);
      return null;
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      outW,
      outH,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null
    );

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0
    );

    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (!complete) {
      console.error("Export FBO incomplete:", gl.checkFramebufferStatus(gl.FRAMEBUFFER));
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.deleteTexture(tex);
      gl.deleteFramebuffer(fbo);
      return null;
    }

    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.colorMask(true, true, true, true);
    gl.viewport(0, 0, outW, outH);
    gl.clearColor(0.0, 0.0, 0.0, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const imgAspect = this.imageWidth / Math.max(this.imageHeight, 1);
    this.bindRenderUniforms(
      { ...params, showOriginal: false },
      1.0,
      1.0,
      0.0,
      0.0,
      outW,
      outH,
      0,
      imgAspect
    );
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.finish();

    const raw = new Uint8Array(outW * outH * 4);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    gl.readPixels(0, 0, outW, outH, gl.RGBA, gl.UNSIGNED_BYTE, raw);

    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.deleteTexture(tex);
    gl.deleteFramebuffer(fbo);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);

    // Flip vertically: WebGL readPixels is bottom-up, image encoders expect top-down
    const rowBytes = outW * 4;
    const flipped = new Uint8Array(raw.length);
    for (let y = 0; y < outH; y++) {
      const srcOffset = (outH - 1 - y) * rowBytes;
      flipped.set(raw.subarray(srcOffset, srcOffset + rowBytes), y * rowBytes);
    }

    return { width: outW, height: outH, rgba: flipped };
  }

  public dispose(): void {
    const gl = this.gl;
    if (this.texture) gl.deleteTexture(this.texture);
    if (this.histTexture) gl.deleteTexture(this.histTexture);
    if (this.histFbo) gl.deleteFramebuffer(this.histFbo);
    gl.deleteTexture(this.curveTexture);
    gl.deleteTexture(this.lut3dTexture);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program);
  }
}
