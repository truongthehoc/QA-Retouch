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

export class WebGLPipeline {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private texture: WebGLTexture | null = null;
  private curveTexture: WebGLTexture;
  private lut3dTexture: WebGLTexture;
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
  private uHsl: WebGLUniformLocation | null;
  private uLutEnabled: WebGLUniformLocation | null;
  private uLutIntensity: WebGLUniformLocation | null;
  private uLutSize: WebGLUniformLocation | null;
  private uLutDomainMin: WebGLUniformLocation | null;
  private uLutDomainMax: WebGLUniformLocation | null;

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
      preserveDrawingBuffer: false,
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
    this.uHsl = gl.getUniformLocation(this.program, "u_hsl[0]");
    this.uLutEnabled = gl.getUniformLocation(this.program, "u_lutEnabled");
    this.uLutIntensity = gl.getUniformLocation(this.program, "u_lutIntensity");
    this.uLutSize = gl.getUniformLocation(this.program, "u_lutSize");
    this.uLutDomainMin = gl.getUniformLocation(this.program, "u_lutDomainMin");
    this.uLutDomainMax = gl.getUniformLocation(this.program, "u_lutDomainMax");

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

  public render(params: RenderParams): void {
    this.resize();
    const gl = this.gl;
    const vw = this.canvas.width;
    const vh = this.canvas.height;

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
    gl.uniform1i(this.uCompareMode, params.compareMode === "split" ? 1 : 0);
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
    } else {
      gl.uniform1i(this.uColorEnabled, 0);
      gl.uniform1i(this.uLutEnabled, 0);
    }

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  public dispose(): void {
    const gl = this.gl;
    if (this.texture) gl.deleteTexture(this.texture);
    gl.deleteTexture(this.curveTexture);
    gl.deleteTexture(this.lut3dTexture);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program);
  }
}
