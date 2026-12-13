"use client";

import { useEffect, useRef } from "react";

const VERTEX_SHADER = `
attribute vec2 a_position;
varying vec2 v_uv;

void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;

uniform float u_time;
uniform vec2 u_resolution;
uniform float u_isDark;
varying vec2 v_uv;

float ribbonGlow(float distanceToRibbon, float thickness, float softness, float falloff) {
  return pow(thickness / (abs(distanceToRibbon) + softness), falloff);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution;
  float aspect = u_resolution.x / u_resolution.y;
  vec2 point = (uv - 0.5) * vec2(aspect, 1.0);

  vec2 flowDirection = normalize(vec2(0.848, -0.53));
  vec2 crossDirection = vec2(-flowDirection.y, flowDirection.x);
  float along = dot(point, flowDirection);
  float across = dot(point, crossDirection);
  float time = u_time;

  float warp = 0.15 * sin(
    along * 1.55 - time * 0.92
    + 0.62 * sin(along * 0.48 + time * 0.31)
  );
  warp += 0.065 * sin(along * 3.25 - time * 1.46 + 0.38 * cos(along * 0.73 + time * 0.22));
  warp += 0.028 * cos(along * 5.4 + time * 0.67 + sin(along * 0.31 - time * 0.18));

  float center = warp + 0.035 * sin(along * 0.58 - time * 0.24);
  float distanceMain = across - center;
  float distanceFiberA = across - (center + 0.052 + 0.017 * sin(along * 4.1 - time * 0.82));
  float distanceFiberB = across - (center - 0.074 + 0.021 * cos(along * 3.55 + time * 1.08));
  float distanceFiberC = across - (center + 0.137 + 0.026 * sin(along * 2.65 - time * 0.71));

  float mainGlow = ribbonGlow(distanceMain, 0.19, 0.075, 0.82);
  float fiberA = ribbonGlow(distanceFiberA, 0.012, 0.008, 1.28);
  float fiberB = ribbonGlow(distanceFiberB, 0.010, 0.008, 1.3);
  float fiberC = ribbonGlow(distanceFiberC, 0.009, 0.007, 1.32);
  float fibers = fiberA + fiberB + fiberC;

  float coreMain = exp(-abs(distanceMain) * 112.0);
  float coreA = exp(-abs(distanceFiberA) * 138.0);
  float coreB = exp(-abs(distanceFiberB) * 146.0);
  float coreC = exp(-abs(distanceFiberC) * 154.0);
  float cores = coreMain + coreA + coreB + coreC;

  float edgeFade = smoothstep(0.0, 0.1, uv.x)
    * smoothstep(0.0, 0.1, 1.0 - uv.x)
    * smoothstep(0.0, 0.1, uv.y)
    * smoothstep(0.0, 0.1, 1.0 - uv.y);
  float colorShift = 0.5 + 0.5 * sin(along * 0.78 - time * 0.42 + 0.45 * sin(along * 0.29 + time * 0.17));
  float energy = edgeFade * (mainGlow * 0.17 + fibers * 0.12 + cores * 0.42);

  vec3 darkBackground = vec3(0.047, 0.047, 0.047);
  vec3 lightBackground = vec3(0.957, 0.969, 0.984);
  vec3 darkDeepBlue = vec3(0.043, 0.145, 0.318);
  vec3 darkBlue = vec3(0.239, 0.506, 0.890);
  vec3 cyan = vec3(0.0, 0.824, 1.0);
  vec3 ice = vec3(0.643, 0.957, 0.992);
  vec3 lightBlue = vec3(0.239, 0.506, 0.890);
  vec3 lightCyan = vec3(0.008, 0.518, 0.780);
  vec3 lightSky = vec3(0.220, 0.741, 0.973);

  vec3 color;
  if (u_isDark > 0.5) {
    vec3 outerSilk = mix(darkDeepBlue, darkBlue, colorShift);
    vec3 fiberSilk = mix(darkBlue, cyan, colorShift);
    color = darkBackground
      + outerSilk * (mainGlow * 0.12)
      + fiberSilk * (fibers * 0.13)
      + cyan * (cores * 0.21)
      + ice * (max(max(coreA, coreB), coreC) * 0.26);
  } else {
    vec3 silkTint = mix(lightBlue, lightCyan, colorShift);
    silkTint = mix(silkTint, lightSky, clamp(cores * 0.18, 0.0, 0.55));
    float lightMix = clamp(energy * 0.26, 0.0, 0.34);
    color = mix(lightBackground, silkTint, lightMix);
  }

  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

export default function AuraCausticWave() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: false,
      powerPreference: "low-power",
    });
    if (!gl) {
      console.error("WebGL is unavailable for the Aura caustic background.");
      return;
    }

    const compileShader = (type: number, source: string) => {
      const shader = gl.createShader(type);
      if (!shader) {
        console.error("Unable to create a WebGL shader.");
        return null;
      }

      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        console.error("Unable to compile the Aura caustic shader.", gl.getShaderInfoLog(shader));
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };

    const vertexShader = compileShader(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fragmentShader = compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vertexShader || !fragmentShader) {
      if (vertexShader) gl.deleteShader(vertexShader);
      if (fragmentShader) gl.deleteShader(fragmentShader);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      console.error("Unable to create the Aura caustic WebGL program.");
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
      return;
    }

    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error("Unable to link the Aura caustic WebGL program.", gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
      return;
    }

    const positionLocation = gl.getAttribLocation(program, "a_position");
    const timeLocation = gl.getUniformLocation(program, "u_time");
    const resolutionLocation = gl.getUniformLocation(program, "u_resolution");
    const darkModeLocation = gl.getUniformLocation(program, "u_isDark");
    const buffer = gl.createBuffer();
    if (positionLocation < 0 || !buffer) {
      console.error("Unable to initialize the Aura caustic WebGL geometry.");
      if (buffer) gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
      return;
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    gl.useProgram(program);
    gl.enableVertexAttribArray(positionLocation);
    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);

    const resizeCanvas = () => {
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
      const width = Math.max(1, Math.round(canvas.clientWidth * pixelRatio));
      const height = Math.max(1, Math.round(canvas.clientHeight * pixelRatio));
      if (canvas.width === width && canvas.height === height) return;
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    };

    let animationFrame: number | null = null;
    let elapsed = 0;
    let previousTimestamp: number | null = null;

    const render = (timestamp: number) => {
      animationFrame = null;
      if (document.hidden) return;

      if (previousTimestamp !== null) {
        elapsed += Math.min((timestamp - previousTimestamp) / 1000, 0.05);
      }
      previousTimestamp = timestamp;

      resizeCanvas();
      gl.useProgram(program);
      gl.uniform1f(timeLocation, elapsed);
      gl.uniform2f(resolutionLocation, canvas.width, canvas.height);
      gl.uniform1f(
        darkModeLocation,
        document.documentElement.classList.contains("dark") ? 1 : 0,
      );
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      animationFrame = requestAnimationFrame(render);
    };

    const stop = () => {
      if (animationFrame !== null) {
        cancelAnimationFrame(animationFrame);
        animationFrame = null;
      }
      previousTimestamp = null;
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stop();
        return;
      }
      if (animationFrame === null) {
        animationFrame = requestAnimationFrame(render);
      }
    };

    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);
    document.addEventListener("visibilitychange", onVisibilityChange);
    gl.clearColor(0.047, 0.047, 0.047, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!document.hidden) {
      animationFrame = requestAnimationFrame(render);
    }

    return () => {
      stop();
      window.removeEventListener("resize", resizeCanvas);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="aura-caustic-wave pointer-events-none fixed inset-0 z-0 h-full w-full"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
