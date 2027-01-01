/* =============================================================================
   LumenCore — ゼロ依存 WebGL2 ピクセルアート描画エンジン
   ・1ワールド画素 = 1バッキング画素（最近傍・にじみなし）
   ・スプライトバッチ / 加算グロー / 動的ライト合成 / 霧 / 夜明けグラデーション
   ========================================================================== */
(function (global) {
  'use strict';

  const MAX_LIGHTS = 16;

  function create(canvas) {
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false,
      premultipliedAlpha: false, powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('WebGL2 が利用できません');

    const state = {
      viewW: 2, viewH: 2,
      sceneTex: null, sceneFbo: null,
      groundTex: null, atlasTex: null, glowTex: null,
      groundProg: null, spriteProg: null, compProg: null,
      fsVao: null, batchVao: null, batchVbo: null,
      loc: {}, lightPos: new Float32Array(MAX_LIGHTS * 4), lightCol: new Float32Array(MAX_LIGHTS * 4),
    };

    /* ------------------------------------------------------------- シェーダ */
    function compile(type, src, label) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(sh);
        gl.deleteShader(sh);
        throw new Error('Shader compile failed (' + label + '): ' + log);
      }
      return sh;
    }
    function program(vsSrc, fsSrc, label) {
      const vs = compile(gl.VERTEX_SHADER, vsSrc, label + '.vs');
      const fs = compile(gl.FRAGMENT_SHADER, fsSrc, label + '.fs');
      const p = gl.createProgram();
      gl.attachShader(p, vs); gl.attachShader(p, fs);
      gl.linkProgram(p);
      gl.deleteShader(vs); gl.deleteShader(fs);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        const log = gl.getProgramInfoLog(p);
        gl.deleteProgram(p);
        throw new Error('Program link failed (' + label + '): ' + log);
      }
      return p;
    }

    const FULL_VS = `#version 300 es
      layout(location=0) in vec2 aPos;
      out vec2 vUv;
      void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

    const GROUND_FS = `#version 300 es
      precision highp float;
      uniform sampler2D uGround;
      uniform vec2 uCam;
      uniform vec2 uView;
      uniform vec2 uWorldSize;
      in vec2 vUv;
      out vec4 outColor;
      void main(){
        vec2 screen = vec2(vUv.x, 1.0 - vUv.y);      // top-left origin
        vec2 wpos = uCam + screen * uView;           // world pixels
        vec2 wuv = wpos / uWorldSize;
        vec3 col = texture(uGround, vec2(wuv.x, 1.0 - wuv.y)).rgb;
        outColor = vec4(col, 1.0);
      }`;

    const SPRITE_VS = `#version 300 es
      layout(location=0) in vec2 aPos;
      layout(location=1) in vec2 aUV;
      layout(location=2) in vec4 aColor;
      uniform vec2 uView;
      out vec2 vUV;
      out vec4 vColor;
      void main(){
        vec2 clip = vec2(aPos.x / uView.x * 2.0 - 1.0, 1.0 - aPos.y / uView.y * 2.0);
        gl_Position = vec4(clip, 0.0, 1.0);
        vUV = aUV; vColor = aColor;
      }`;

    const SPRITE_FS = `#version 300 es
      precision highp float;
      uniform sampler2D uTex;
      in vec2 vUV;
      in vec4 vColor;
      out vec4 outColor;
      void main(){
        vec4 t = texture(uTex, vUV);
        outColor = t * vColor;
      }`;

    const COMP_FS = `#version 300 es
      precision highp float;
      uniform sampler2D uScene;
      uniform vec2 uRes;
      uniform vec2 uCam;
      uniform vec3 uAmbient;
      uniform vec3 uFogColor;
      uniform vec3 uHurtColor;
      uniform float uTime;
      uniform float uFog;
      uniform float uDawn;
      uniform float uHurt;
      uniform float uFlash;
      uniform float uBoss;
      uniform float uQuant;
      uniform int uLightCount;
      uniform vec4 uLightPos[${MAX_LIGHTS}];
      uniform vec4 uLightCol[${MAX_LIGHTS}];
      in vec2 vUv;
      out vec4 outColor;

      const mat4 BAYER = mat4(
        0.0, 8.0, 2.0, 10.0,
        12.0, 4.0, 14.0, 6.0,
        3.0, 11.0, 1.0, 9.0,
        15.0, 7.0, 13.0, 5.0);

      float hash21(vec2 p){
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main(){
        vec3 col = texture(uScene, vUv).rgb;
        vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y); // top-left screen px
        vec2 uv = p / uRes;

        // 動的ライト（暖色の魔法・灯・冷たい精霊・ボスの紫）
        vec3 lightSum = vec3(0.0);
        for (int i = 0; i < ${MAX_LIGHTS}; i++) {
          if (i >= uLightCount) break;
          vec4 lp = uLightPos[i];
          float d = distance(p, lp.xy);
          if (d < lp.z) {
            float t = 1.0 - d / lp.z;
            float att = t * t * (3.0 - 2.0 * t);
            att = att * 0.82 + smoothstep(0.52, 0.0, d / lp.z) * 0.42;
            lightSum += uLightCol[i].rgb * (uLightCol[i].a * att);
          }
        }
        vec3 lit = col * (uAmbient + lightSum) + col * lightSum * 0.08;

        // 薄い霧（世界座標でゆっくり流れる）
        if (uFog > 0.001) {
          vec2 fp = (p + uCam) * 0.019;
          float n = vnoise(fp + vec2(uTime * 0.021, uTime * 0.008));
          n = n * 0.68 + vnoise(fp * 2.35 + vec2(-uTime * 0.031, 3.7)) * 0.32;
          float fogAmt = smoothstep(0.46, 0.92, n) * uFog;
          lit = mix(lit, uFogColor, fogAmt);
        }

        // 夜明け：斜めの光条と暖色のグレード
        if (uDawn > 0.01) {
          float beams = sin((p.x * 0.52 + p.y * 0.86) * 0.048 + uTime * 0.10);
          beams = pow(max(beams, 0.0), 5.0);
          float fromTop = smoothstep(1.05, 0.05, uv.y);
          lit += vec3(1.0, 0.72, 0.38) * beams * fromTop * uDawn * 0.32;
          vec3 warm = lit * vec3(1.18, 1.0, 0.82) + vec3(0.075, 0.038, 0.008);
          lit = mix(lit, warm, clamp(uDawn * 0.62, 0.0, 1.0));
          lit += vec3(0.055, 0.026, 0.004) * uDawn;
        }

        // ボス戦の紫がかった翳り
        if (uBoss > 0.005) {
          vec2 q = uv - vec2(0.5, 0.48);
          float v = smoothstep(0.42, 1.02, length(q * vec2(1.0, 1.25)));
          lit = mix(lit, lit * vec3(0.83, 0.74, 0.99) + vec3(0.035, 0.0, 0.075), uBoss * 0.24);
          lit -= vec3(0.055, 0.018, 0.095) * uBoss * v;
        }

        // 周辺減光
        vec2 q = uv - 0.5;
        float vig = smoothstep(0.36, 0.84, length(q * vec2(0.95, 1.08)));
        lit *= 1.0 - vig * 0.34;

        // 被弾
        if (uHurt > 0.002) {
          lit = mix(lit, uHurtColor, clamp(uHurt * vig * 0.82, 0.0, 0.8));
          lit += vec3(0.20, 0.02, 0.03) * uHurt * vig;
        }
        // 夜明け・撃破のフラッシュ
        lit = mix(lit, vec3(1.0, 0.94, 0.78), clamp(uFlash, 0.0, 1.0));

        // 16bit 風の色段（浅いディザ）
        if (uQuant > 0.5) {
          ivec2 bq = ivec2(mod(p, 4.0));
          float b = (BAYER[bq.x][bq.y] + 0.5) / 16.0 - 0.5;
          float levels = 31.0;
          lit = floor(clamp(lit, 0.0, 1.0) * levels + b + 0.5) / levels;
        }
        outColor = vec4(clamp(lit, 0.0, 1.0), 1.0);
      }`;

    /* ------------------------------------------------------------ プログラマ */
    function initPrograms() {
      state.groundProg = program(FULL_VS, GROUND_FS, 'ground');
      state.spriteProg = program(SPRITE_VS, SPRITE_FS, 'sprite');
      state.compProg = program(FULL_VS, COMP_FS, 'composite');
      state.loc = {
        ground: {
          uGround: gl.getUniformLocation(state.groundProg, 'uGround'),
          uCam: gl.getUniformLocation(state.groundProg, 'uCam'),
          uView: gl.getUniformLocation(state.groundProg, 'uView'),
          uWorldSize: gl.getUniformLocation(state.groundProg, 'uWorldSize'),
        },
        sprite: {
          uView: gl.getUniformLocation(state.spriteProg, 'uView'),
          uTex: gl.getUniformLocation(state.spriteProg, 'uTex'),
        },
        comp: {
          uScene: gl.getUniformLocation(state.compProg, 'uScene'),
          uRes: gl.getUniformLocation(state.compProg, 'uRes'),
          uCam: gl.getUniformLocation(state.compProg, 'uCam'),
          uAmbient: gl.getUniformLocation(state.compProg, 'uAmbient'),
          uFogColor: gl.getUniformLocation(state.compProg, 'uFogColor'),
          uHurtColor: gl.getUniformLocation(state.compProg, 'uHurtColor'),
          uTime: gl.getUniformLocation(state.compProg, 'uTime'),
          uFog: gl.getUniformLocation(state.compProg, 'uFog'),
          uDawn: gl.getUniformLocation(state.compProg, 'uDawn'),
          uHurt: gl.getUniformLocation(state.compProg, 'uHurt'),
          uFlash: gl.getUniformLocation(state.compProg, 'uFlash'),
          uBoss: gl.getUniformLocation(state.compProg, 'uBoss'),
          uQuant: gl.getUniformLocation(state.compProg, 'uQuant'),
          uLightCount: gl.getUniformLocation(state.compProg, 'uLightCount'),
          uLightPos: gl.getUniformLocation(state.compProg, 'uLightPos[0]'),
          uLightCol: gl.getUniformLocation(state.compProg, 'uLightCol[0]'),
        },
      };
    }

    function initGeometry() {
      // Fullscreen triangle
      state.fsVao = gl.createVertexArray();
      gl.bindVertexArray(state.fsVao);
      const fsBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, fsBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);

      // Dynamic sprite batch
      state.batchVao = gl.createVertexArray();
      gl.bindVertexArray(state.batchVao);
      state.batchVbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, state.batchVbo);
      gl.bufferData(gl.ARRAY_BUFFER, 8 * 6 * 6 * 4, gl.DYNAMIC_DRAW);
      const stride = 8 * 4;
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);
      gl.bindVertexArray(null);
    }

    /* -------------------------------------------------------------- テクスチャ */
    function uploadCanvas(cv, opts) {
      const o = opts || {};
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, o.flip !== false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
      const filter = o.linear ? gl.LINEAR : gl.NEAREST;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      return tex;
    }

    function destroyTarget() {
      if (state.sceneFbo) gl.deleteFramebuffer(state.sceneFbo);
      if (state.sceneTex) gl.deleteTexture(state.sceneTex);
      state.sceneFbo = null; state.sceneTex = null;
    }
    function createTarget(w, h) {
      destroyTarget();
      state.sceneTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, state.sceneTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      state.sceneFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, state.sceneFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, state.sceneTex, 0);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Scene framebuffer incomplete: 0x' + status.toString(16));
    }

    /* ---------------------------------------------------------------- 公開 API */
    function resize(w, h) {
      w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w; canvas.height = h;
      }
      if (state.viewW !== w || state.viewH !== h || !state.sceneFbo) {
        state.viewW = w; state.viewH = h;
        createTarget(w, h);
      }
    }

    function loadArt(art) {
      if (state.groundTex) gl.deleteTexture(state.groundTex);
      if (state.atlasTex) gl.deleteTexture(state.atlasTex);
      if (state.glowTex) gl.deleteTexture(state.glowTex);
      state.groundTex = uploadCanvas(art.ground, { flip: true, linear: false });
      state.atlasTex = uploadCanvas(art.atlas, { flip: true, linear: false });
      state.glowTex = uploadCanvas(art.glow, { flip: true, linear: true });
    }

    function useFullscreen(prog) {
      gl.bindVertexArray(state.fsVao);
      gl.useProgram(prog);
    }

    function beginScene() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, state.sceneFbo);
      gl.viewport(0, 0, state.viewW, state.viewH);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.clearColor(0.035, 0.06, 0.12, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }

    function drawGround(camX, camY, worldW, worldH) {
      gl.disable(gl.BLEND);
      useFullscreen(state.groundProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, state.groundTex);
      const l = state.loc.ground;
      gl.uniform1i(l.uGround, 0);
      gl.uniform2f(l.uCam, camX, camY);
      gl.uniform2f(l.uView, state.viewW, state.viewH);
      gl.uniform2f(l.uWorldSize, worldW, worldH);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function uploadAndDraw(verts, count) {
      const n = verts.length;
      if (!n) return;
      gl.bindVertexArray(state.batchVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, state.batchVbo);
      const f32 = new Float32Array(n);
      for (let i = 0; i < n; i++) f32[i] = verts[i];
      gl.bufferData(gl.ARRAY_BUFFER, f32, gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, n / 8);
    }

    function drawAtlasBatch(verts) {
      if (!verts.length) return;
      gl.useProgram(state.spriteProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, state.atlasTex);
      const l = state.loc.sprite;
      gl.uniform1i(l.uTex, 0);
      gl.uniform2f(l.uView, state.viewW, state.viewH);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      uploadAndDraw(verts);
    }

    function composite(opts) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, state.viewW, state.viewH);
      gl.disable(gl.BLEND);
      useFullscreen(state.compProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, state.sceneTex);
      const l = state.loc.comp;
      gl.uniform1i(l.uScene, 0);
      gl.uniform2f(l.uRes, state.viewW, state.viewH);
      gl.uniform2f(l.uCam, opts.camX, opts.camY);
      const amb = opts.ambient || [0.6, 0.68, 0.92];
      gl.uniform3f(l.uAmbient, amb[0], amb[1], amb[2]);
      const fog = opts.fogColor || [0.5, 0.75, 0.9];
      gl.uniform3f(l.uFogColor, fog[0], fog[1], fog[2]);
      const hurtCol = opts.hurtColor || [0.9, 0.12, 0.16];
      gl.uniform3f(l.uHurtColor, hurtCol[0], hurtCol[1], hurtCol[2]);
      gl.uniform1f(l.uTime, opts.time || 0);
      gl.uniform1f(l.uFog, opts.fog == null ? 0.16 : opts.fog);
      gl.uniform1f(l.uDawn, opts.dawn || 0);
      gl.uniform1f(l.uHurt, opts.hurt || 0);
      gl.uniform1f(l.uFlash, opts.flash || 0);
      gl.uniform1f(l.uBoss, opts.boss || 0);
      gl.uniform1f(l.uQuant, opts.quant === false ? 0 : 1);

      const lights = opts.lights || [];
      const n = Math.min(MAX_LIGHTS, lights.length);
      for (let i = 0; i < n; i++) {
        const li = lights[i];
        state.lightPos[i * 4 + 0] = li.x - opts.camX;
        state.lightPos[i * 4 + 1] = li.y - opts.camY;
        state.lightPos[i * 4 + 2] = li.r;
        state.lightPos[i * 4 + 3] = 0;
        state.lightCol[i * 4 + 0] = li.c[0];
        state.lightCol[i * 4 + 1] = li.c[1];
        state.lightCol[i * 4 + 2] = li.c[2];
        state.lightCol[i * 4 + 3] = li.i == null ? 1 : li.i;
      }
      gl.uniform1i(l.uLightCount, n);
      if (n > 0) {
        gl.uniform4fv(l.uLightPos, state.lightPos);
        gl.uniform4fv(l.uLightCol, state.lightCol);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function drawGlowBatch(verts) {
      if (!verts.length) return;
      gl.useProgram(state.spriteProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, state.glowTex);
      const l = state.loc.sprite;
      gl.uniform1i(l.uTex, 0);
      gl.uniform2f(l.uView, state.viewW, state.viewH);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      uploadAndDraw(verts);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }

    function drawOverlayBatch(verts) {
      if (!verts.length) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, state.viewW, state.viewH);
      gl.useProgram(state.spriteProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, state.atlasTex);
      const l = state.loc.sprite;
      gl.uniform1i(l.uTex, 0);
      gl.uniform2f(l.uView, state.viewW, state.viewH);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      uploadAndDraw(verts);
    }

    function getGL() { return gl; }
    function getSize() { return { w: state.viewW, h: state.viewH }; }

    initPrograms();
    initGeometry();

    return {
      gl, resize, loadArt, beginScene, drawGround, drawAtlasBatch,
      composite, drawGlowBatch, drawOverlayBatch, getGL, getSize,
    };
  }

  global.Lumen = { create, MAX_LIGHTS };
})(typeof window !== 'undefined' ? window : globalThis);
